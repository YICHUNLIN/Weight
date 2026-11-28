# 地磅資料備份(Garage)

`backup` 服務每小時整點把 `/mnt/usb1/scale_server` 同步到 Garage(`https://s3.kmn.tw`),容器啟動時會先跑一次。
規格見 [specs/0001-garage-scheduled-backup.md](specs/0001-garage-scheduled-backup.md)。

## 備份了什麼

- 有備份:`weights/`、`daily_configs/`、`items.json`
- **沒有備份**:`config.json` 與 `config.json*` 備份檔(含認證密碼),請另外保存

遠端結構:

```
<bucket>/<site>/current/                    最新鏡像
<bucket>/<site>/history/<YYYY-MM-DD_HHMM>/  該次同步被覆蓋或刪除的舊檔
```

目前的對應(2026-11-28):總公司用 bucket `weightscale01`、預拌廠工務所用 `weightscale02`,各有自己的金鑰,前綴都是 `hq`。
金鑰只對自己的 bucket 有權限,bucket 與金鑰配錯會得到 `Operation is not allowed for this key`。

## 部署(每站做一次)

1. 在 Garage 建好 bucket,以及一組對該 bucket 有讀寫權限的 access key。
2. 在主機上建立設定檔(範本見 `backup/.env.example`):

   ```shell
   sudo cp backup/.env.example /root/.backup.env
   sudo nano /root/.backup.env      # 填 BACKUP_SITE、bucket、金鑰
   sudo chmod 600 /root/.backup.env
   ```

3. 建置並啟動:

   ```shell
   sudo docker compose build backup
   sudo docker compose up -d backup
   sudo docker compose logs backup
   ```

   看到 `[backup] 成功` 就完成了。

沒有 `/root/.backup.env` 時其他服務照常啟動,`backup` 只會每小時在 log 記一次「缺少設定」。
改過設定檔後要 `sudo docker compose up -d backup` 重建容器才會生效。

## Discord 通知

在 `/root/.backup.env` 加上 webhook 網址後,每次備份的結果(成功或失敗與原因)會推到 Discord:

```
BACKUP_DISCORD_WEBHOOK=https://discord.com/api/webhooks/...
BACKUP_DISCORD_NOTIFY=always
```

- `BACKUP_DISCORD_NOTIFY`:`always`(預設,每小時每站一則)、`failure`(只在失敗時通知)、`off`。
- webhook 網址等同密碼,拿到的人就能在頻道發言,只放在主機上,不進 repo。
- 通知送不出去只會在 log 記一行,不影響備份本身。
- 訊息以 `[bucket/站點]` 開頭,用來分辨是哪一站。

## 查看狀態

```shell
sudo docker compose logs --tail 50 backup
```

每次執行會有一行 `開始` 與一行 `成功` 或 `失敗:<原因>`。失敗不需要處理,下一個整點會自動重試;
連續失敗時常見原因:

| log 中的錯誤 | 原因 |
| --- | --- |
| `Source address not allowed for this bucket` | 站點的對外 IP 不在 s3.kmn.tw 的白名單(2026-11-28 兩站都是 59.120.127.133) |
| `AuthorizationHeaderMalformed ... expected: .../kmn/s3/...` | `BACKUP_S3_REGION` 填錯,要填 `kmn` |
| `Operation is not allowed for this key` | 金鑰對該 bucket 沒有讀寫權限 |
| `Invalid signature` / `SignatureDoesNotMatch` | secret key 填錯 |
| `來源 /data 不存在或是空的` | 資料磁碟沒掛上 |

要立刻手動跑一次:

```shell
sudo docker compose exec backup backup.sh
```

## 還原

用 `backup` 容器內的 rclone(金鑰已在環境變數中)。先還原到暫存目錄檢查,再搬回去。

```shell
# 還原最新鏡像到 /tmp/restore
sudo docker compose run --rm -v /tmp/restore:/restore --entrypoint sh backup -c '
  export RCLONE_CONFIG_GARAGE_TYPE=s3 RCLONE_CONFIG_GARAGE_PROVIDER=Other \
         RCLONE_CONFIG_GARAGE_ENDPOINT=$BACKUP_S3_ENDPOINT RCLONE_CONFIG_GARAGE_REGION=${BACKUP_S3_REGION:-garage} \
         RCLONE_CONFIG_GARAGE_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY RCLONE_CONFIG_GARAGE_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_KEY \
         RCLONE_CONFIG_GARAGE_FORCE_PATH_STYLE=true
  rclone copy garage:$BACKUP_S3_BUCKET/$BACKUP_SITE/current /restore -v'
```

- 要拿某個舊版:把 `current` 換成 `history/<時間戳>`;把 `rclone copy ... /restore` 換成
  `rclone lsf garage:$BACKUP_S3_BUCKET/$BACKUP_SITE/history/` 可列出有哪些時間點。
- 搬回正式位置前先停掉地磅服務:`sudo docker compose stop scale_server`,把檔案複製到
  `/mnt/usb1/scale_server/` 後再 `sudo docker compose start scale_server`。
- 空目錄不會被備份(S3 沒有目錄的概念),還原後若缺 `daily_configs/` 等空目錄,程式會自行建立。
- `config.json` 不在備份裡,要另外放回去。
