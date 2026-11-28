#!/bin/sh
# 把 /data(地磅資料,唯讀掛載)同步到 Garage。
#   <bucket>/<site>/current/              最新鏡像
#   <bucket>/<site>/history/<時間戳>/     這次同步被覆蓋或刪除的舊檔
set -u

SRC="${BACKUP_SRC:-/data}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [backup] $*"; }

# 把結果推到 Discord(有設 BACKUP_DISCORD_WEBHOOK 才送)。
# BACKUP_DISCORD_NOTIFY:always(預設,每次都送)、failure(只送失敗)、off。
# 通知送不出去只記 log,不影響備份結果。
notify() { # $1=ok|fail  $2=訊息
    [ -n "${BACKUP_DISCORD_WEBHOOK:-}" ] || return 0
    case "${BACKUP_DISCORD_NOTIFY:-always}" in
        off) return 0 ;;
        failure) [ "$1" = fail ] || return 0 ;;
    esac
    if [ "$1" = ok ]; then icon="✅"; else icon="❌"; fi
    label="${BACKUP_S3_BUCKET:-?}/${BACKUP_SITE:-?}"
    # 訊息放進 JSON 字串:去掉引號、反斜線與控制字元,並限制長度
    text="$(printf '%s' "$icon 地磅備份 [$label] $2" | tr -d '"\\' | tr '\n\r\t' '   ' | cut -c1-600)"
    curl -fsS -m 15 -o /dev/null -H 'Content-Type: application/json' \
        -d "{\"content\":\"$text\"}" "$BACKUP_DISCORD_WEBHOOK" 2>/dev/null \
        || log "Discord 通知送出失敗"
}

missing=""
for v in BACKUP_SITE BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY; do
    eval "val=\${$v:-}"
    [ -n "$val" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
    log "失敗:缺少設定$missing(請檢查 /root/.backup.env)"
    notify fail "失敗:缺少設定$missing"
    exit 1
fi

# 來源不存在或沒有任何可備份的檔案時中止,避免磁碟沒掛上時把遠端清空
if [ ! -d "$SRC" ] || [ -z "$(find "$SRC" -type f ! -name 'config.json*' | head -n 1)" ]; then
    log "失敗:來源 $SRC 不存在或是空的,略過這次同步,遠端不變"
    notify fail "失敗:來源目錄不存在或是空的(磁碟沒掛上?),遠端不變"
    exit 1
fi

export RCLONE_CONFIG_GARAGE_TYPE=s3
export RCLONE_CONFIG_GARAGE_PROVIDER=Other
export RCLONE_CONFIG_GARAGE_ENDPOINT="$BACKUP_S3_ENDPOINT"
export RCLONE_CONFIG_GARAGE_REGION="${BACKUP_S3_REGION:-garage}"
export RCLONE_CONFIG_GARAGE_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY"
export RCLONE_CONFIG_GARAGE_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_KEY"
export RCLONE_CONFIG_GARAGE_FORCE_PATH_STYLE=true

DEST="garage:$BACKUP_S3_BUCKET/$BACKUP_SITE"
STAMP="$(date '+%Y-%m-%d_%H%M')"

OUT="$(mktemp)"
log "開始:$SRC -> $BACKUP_S3_BUCKET/$BACKUP_SITE/current"
# config.json 與它的備份檔(config.json.bak-...)都含密碼,不上傳
rclone sync "$SRC" "$DEST/current" \
        --backup-dir "$DEST/history/$STAMP" \
        --exclude "/config.json*" \
        --stats-one-line --stats 0 -v >"$OUT" 2>&1
rc=$?
cat "$OUT"
if [ "$rc" -eq 0 ]; then
    up="$(grep -cE ': Copied \((new|replaced existing)\)' "$OUT")"
    old="$(grep -c ': Copied (server-side copy)' "$OUT")"
    log "成功:上傳 $up 個檔案,$old 個舊版移入 history"
    notify ok "成功:上傳 $up 個檔案,$old 個舊版移入 history"
    rm -f "$OUT"
else
    # 取最後一則錯誤的重點(api error 之後的部分)給通知用
    reason="$(grep -E 'NOTICE: Failed|ERROR' "$OUT" | tail -n 1 | sed -E 's/.*api error //; s/^[0-9/]+ [0-9:]+ (NOTICE|ERROR) *: *//' | cut -c1-300)"
    log "失敗:rclone 結束碼 $rc,下一個整點重試"
    notify fail "失敗:${reason:-rclone 結束碼 $rc},下一個整點重試"
    rm -f "$OUT"
    exit 1
fi
