#!/bin/sh
# 啟動時先備份一次,之後每個整點執行。
# 單次失敗只記錄,不讓容器結束,下一個整點自動重試。

trap 'exit 0' TERM INT

while true; do
    /usr/local/bin/backup.sh
    # 睡到下一個整點
    sleep $((3600 - $(date +%s) % 3600)) &
    wait $!
done
