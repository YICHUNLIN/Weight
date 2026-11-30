#!/bin/sh
# 把 /data(地磅資料,唯讀掛載)同步到 Garage。
#   <bucket>/<site>/current/              最新鏡像
#   <bucket>/<site>/history/<時間戳>/     這次同步被覆蓋或刪除的舊檔
set -u

SRC="${BACKUP_SRC:-/data}"
# 每次執行的結果記在這裡,供每日總結使用。放在容器內,容器重建後從頭累計
STATE="${BACKUP_STATE_DIR:-/var/lib/backup}"
mkdir -p "$STATE" 2>/dev/null

# Discord 通知(有設 BACKUP_DISCORD_WEBHOOK 才送)。BACKUP_DISCORD_NOTIFY:
#   daily(預設)每天一則總結,另外在開始失敗與恢復時各送一則;always 每次都送;failure 只送失敗;off 不送。
# 通知送不出去只記 log,不影響備份結果。
MODE="${BACKUP_DISCORD_NOTIFY:-daily}"
DAILY_HOUR="${BACKUP_DISCORD_DAILY_HOUR:-8}"
LABEL="${BACKUP_S3_BUCKET:-?}/${BACKUP_SITE:-?}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [backup] $*"; }

# 要放進 JSON 字串的文字:去掉引號、反斜線與控制字元,並限制長度
san() { printf '%s' "$1" | tr -d '"\\' | tr '\n\r\t' '   ' | cut -c1-400; }

discord() { # $1=已用 san 處理過的內容(可含 \n 換行)
    curl -fsS -m 15 -o /dev/null -H 'Content-Type: application/json' \
        -d "{\"content\":\"$1\"}" "$BACKUP_DISCORD_WEBHOOK" 2>/dev/null
}

# 單次結果的即時通知。
#   always / failure:照字面,每次或每次失敗都送。
#   daily:只在「開始失敗」與「恢復正常」時各送一則;連續失敗期間不重複送,細節留給每日總結。
notify() { # $1=ok|fail  $2=訊息
    [ -n "${BACKUP_DISCORD_WEBHOOK:-}" ] || return 0
    case "$MODE" in
        always) ;;
        failure) [ "$1" = fail ] || return 0 ;;
        daily)
            if [ "$1" = fail ]; then
                [ -f "$STATE/failing" ] && return 0
                # 送出去才記下「已通知」;送不出去(多半是斷網)下次失敗再試
                if discord "$(san "❌ 地磅備份 [$LABEL] $2")"; then
                    date '+%m-%d %H:%M' > "$STATE/failing"
                else
                    log "Discord 通知送出失敗"
                fi
            elif [ -f "$STATE/failing" ]; then
                if discord "$(san "✅ 地磅備份 [$LABEL] 已恢復正常(自 $(cat "$STATE/failing") 起失敗)")"; then
                    rm -f "$STATE/failing"
                else
                    log "Discord 通知送出失敗"
                fi
            fi
            return 0 ;;
        *) return 0 ;;
    esac
    if [ "$1" = ok ]; then icon="✅"; else icon="❌"; fi
    discord "$(san "$icon 地磅備份 [$LABEL] $2")" || log "Discord 通知送出失敗"
}

# 每日總結(daily 模式):每天過了 DAILY_HOUR 點的第一次執行,把上次總結以來的結果彙整成一則
summary() {
    [ "$MODE" = daily ] && [ -n "${BACKUP_DISCORD_WEBHOOK:-}" ] || return 0
    today="$(date '+%Y-%m-%d')"
    hour="$(date '+%H')"; hour="${hour#0}"
    last=""
    [ -f "$STATE/last-summary" ] && last="$(cat "$STATE/last-summary")"
    if [ -z "$last" ] && [ "$hour" -ge "$DAILY_HOUR" ]; then
        # 容器剛建立且今天的總結時間已過:從明天開始送,避免一啟動就送只有一筆的總結
        echo "$today" > "$STATE/last-summary"
        return 0
    fi
    [ "$last" != "$today" ] && [ "$hour" -ge "$DAILY_HOUR" ] || return 0
    [ -s "$STATE/runs" ] || return 0

    # runs 每行:時間<TAB>ok|fail<TAB>上傳數<TAB>舊版數<TAB>失敗原因
    text="$(awk -F'\t' -v label="$LABEL" '
        NR == 1 { first = $1 }
        { lastt = $1; state = $2; n++ }
        $2 == "ok"   { ok++; up += $3; old += $4 }
        $2 == "fail" { fail++; ft = $1; fr = $5 }
        END {
            icon = (fail == 0) ? "✅" : (ok == 0 ? "❌" : "⚠️")
            printf "%s 地磅備份 [%s] 每日總結(%s ~ %s)", icon, label, first, lastt
            printf "\\n備份 %d 次:成功 %d、失敗 %d", n, ok, fail
            printf "\\n上傳 %d 個檔案,%d 個舊版移入 history", up, old
            if (fail > 0) printf "\\n最後一次失敗 %s:%s", ft, fr
            printf "\\n目前狀態:%s", (state == "ok") ? "正常" : "失敗中"
        }' "$STATE/runs")"
    if discord "$text"; then
        echo "$today" > "$STATE/last-summary"
        : > "$STATE/runs"
        log "已送出每日總結"
    else
        # 沒送出去就保留紀錄,下一次執行再試
        log "Discord 每日總結送出失敗,下次執行再試"
    fi
}

# 收尾:記錄結果、通知、(該送的話)送每日總結,然後結束
finish() { # $1=ok|fail  $2=上傳數  $3=舊版數  $4=訊息(失敗時為原因)
    printf '%s\t%s\t%s\t%s\t%s\n' "$(date '+%m-%d %H:%M')" "$1" "$2" "$3" "$(san "$4")" >> "$STATE/runs"
    if [ "$1" = ok ]; then
        notify ok "成功:$4"
    else
        notify fail "失敗:$4,下一個整點重試"
    fi
    summary
    [ "$1" = ok ] && exit 0
    exit 1
}

missing=""
for v in BACKUP_SITE BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY; do
    eval "val=\${$v:-}"
    [ -n "$val" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
    log "失敗:缺少設定$missing(請檢查 /root/.backup.env)"
    finish fail 0 0 "缺少設定$missing"
fi

# 來源不存在或沒有任何可備份的檔案時中止,避免磁碟沒掛上時把遠端清空
if [ ! -d "$SRC" ] || [ -z "$(find "$SRC" -type f ! -name 'config.json*' | head -n 1)" ]; then
    log "失敗:來源 $SRC 不存在或是空的,略過這次同步,遠端不變"
    finish fail 0 0 "來源目錄不存在或是空的(磁碟沒掛上?),遠端不變"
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
    rm -f "$OUT"
    log "成功:上傳 $up 個檔案,$old 個舊版移入 history"
    finish ok "$up" "$old" "上傳 $up 個檔案,$old 個舊版移入 history"
else
    # 取最後一則錯誤的重點(api error 之後的部分)給通知用
    reason="$(grep -E 'NOTICE: Failed|ERROR' "$OUT" | tail -n 1 | sed -E 's/.*api error //; s/^[0-9/]+ [0-9:]+ (NOTICE|ERROR) *: *//' | cut -c1-300)"
    rm -f "$OUT"
    log "失敗:rclone 結束碼 $rc,下一個整點重試"
    finish fail 0 0 "${reason:-rclone 結束碼 $rc}"
fi
