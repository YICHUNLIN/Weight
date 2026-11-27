#!/bin/sh
# 把 /data(地磅資料,唯讀掛載)同步到 Garage。
#   <bucket>/<site>/current/              最新鏡像
#   <bucket>/<site>/history/<時間戳>/     這次同步被覆蓋或刪除的舊檔
set -u

SRC="${BACKUP_SRC:-/data}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [backup] $*"; }

missing=""
for v in BACKUP_SITE BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY; do
    eval "val=\${$v:-}"
    [ -n "$val" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
    log "失敗:缺少設定$missing(請檢查 /root/.backup.env)"
    exit 1
fi

# 來源不存在或沒有任何可備份的檔案時中止,避免磁碟沒掛上時把遠端清空
if [ ! -d "$SRC" ] || [ -z "$(find "$SRC" -type f ! -name config.json | head -n 1)" ]; then
    log "失敗:來源 $SRC 不存在或是空的,略過這次同步,遠端不變"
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

log "開始:$SRC -> $BACKUP_S3_BUCKET/$BACKUP_SITE/current"
if rclone sync "$SRC" "$DEST/current" \
        --backup-dir "$DEST/history/$STAMP" \
        --exclude "/config.json" \
        --stats-one-line --stats 0 -v 2>&1; then
    log "成功"
else
    log "失敗:rclone 結束碼 $?,下一個整點重試"
    exit 1
fi
