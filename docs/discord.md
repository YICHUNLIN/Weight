# 過磅資料推送到 Discord

每新增一筆過磅紀錄,站點會把資料與當下的 CCTV 照片推到自己的 Discord 頻道。
規格見 [specs/0003-record-discord-push.md](specs/0003-record-discord-push.md)。

(備份結果的 Discord 通知是另一件事,見 [backup.md](backup.md)。)

## 訊息內容

日期、時間(台灣時間)、車號、貨物內容、來源或目的地(進場顯示「來源」、出場顯示「目的地」)、總重、空重、淨重(總重減空重),照片以附件附上。
沒有鏡頭或截圖失敗時只送文字,訊息下方會註明「無照片」。

- 只有「新增過磅紀錄」會推送;補件、修改、刪除不會,所以紀錄事後被改或刪,Discord 上那則不會跟著變。
- 訊息在 CCTV 截圖結束後才送出,通常比存檔晚 1~2 秒,攝影機沒回應時最多 15 秒。
- 推送在背景進行,Discord 慢或連不上都不影響過磅存檔。

## 設定

webhook 網址等同密碼(拿到的人就能在頻道發言),**只**寫在站點主機的 `/mnt/usb1/scale_server/config.json`,
不進 repo,也不在 Garage 備份範圍:

```json
"DISCORD_RECORD_WEBHOOK": {"value": "https://discord.com/api/webhooks/...", "type": "string"}
```

- 改完不必重啟,下一筆紀錄就生效。
- 要停用就把 `value` 改成空字串或整行拿掉。
- 兩站各用自己的 webhook(總公司、預拌廠各一個頻道)。

## 排錯

```bash
sudo docker compose logs --tail 100 scale_server | grep Discord
```

| log | 原因 |
| --- | --- |
| (完全沒有 Discord 字樣,也沒收到訊息) | 沒設定 `DISCORD_RECORD_WEBHOOK`,或 `config.json` 不是合法 JSON |
| `DISCORD_RECORD_WEBHOOK 格式不對` | 網址不是 `https://discord.com/api/webhooks/<id>/<token>` |
| `推送失敗(404)` 或 `(401)` | webhook 已被刪除或網址貼錯 |
| `推送失敗(TimeoutError)` 等,連續 3 次 | 站點連不到 Discord(斷網);這筆不會補發 |
| `推送失敗(413)` 後收到無照片的訊息 | 照片太大被拒,已自動改送純文字 |

失敗會重試 2 次(間隔 3 秒)後放棄。斷網期間的過磅不會在恢復後補推,紀錄本身照常存檔。

要手動重推某一筆既有的紀錄(例如驗證設定),在站點上執行;日期是 `weights/` 下的資料夾名稱(UTC 日期),id 是其下的資料夾名稱:

```bash
sudo docker compose exec scale_server node tools/discord-push.js 2026-11-28 1795873383514
```

這個指令只讀紀錄與設定,不會碰地磅串口,也不會新增或修改紀錄。
