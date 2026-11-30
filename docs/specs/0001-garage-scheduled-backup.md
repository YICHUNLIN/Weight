# 0001. 地磅資料定時備份到 Garage

日期:2026-11-27
狀態:已完成

## 背景與目標

兩個地磅站點(總公司 `rpi`、預拌廠工務所 `rpi3-scale`)的過磅紀錄都只存在各自樹莓派的
`/mnt/usb1/scale_server` 目錄,沒有任何異地副本。樹莓派的儲存媒體一旦損壞,紀錄就全部遺失。

目標:兩站每小時自動把地磅資料同步到自家的 Garage(S3 相容,`https://s3.kmn.tw`),
被覆蓋或刪除的舊檔保留歷史版本,並且能在需要時還原。

## 範圍

- **包含**
  - 兩站的 `weights/`、`daily_configs/`、`items.json` 每小時同步到 Garage
  - 被覆蓋/刪除的檔案保留歷史版本
  - 備份失敗時可從 log 查到原因
  - 還原步驟文件
  - 每次備份的結果(成功或失敗)推到 Discord(2026-11-28 使用者追加)
- **不包含**
  - `config.json`(內含 AUTH_CLIENT_SECRET 與帳號密碼,依決議排除,需另外手動保存)
  - `scale_server_global`(VPS)與 `scale_ws` 的資料
  - Garage 本身的建置、bucket 與金鑰的建立(由使用者在 Garage 端完成)
  - 歷史版本的自動清除(見開放問題)

## 需求細節

### 備份來源(每站相同)

| 路徑 | 內容 | 是否備份 |
| --- | --- | --- |
| `/mnt/usb1/scale_server/weights/` | 過磅紀錄(依日期分目錄的 JSON) | 是 |
| `/mnt/usb1/scale_server/daily_configs/` | 每日設定 | 是 |
| `/mnt/usb1/scale_server/items.json` | 品項清單 | 是 |
| `/mnt/usb1/scale_server/config.json` | 串口與認證設定(含密碼) | **否** |

### 備份目的地

同一個 bucket,以站點名稱當前綴區分:

```
s3://<bucket>/<site>/current/...                    ← 與站點資料一致的最新鏡像
s3://<bucket>/<site>/history/<YYYY-MM-DD_HHMM>/...  ← 該次同步被覆蓋或刪除的舊檔
```

`<site>` 由各站的環境變數決定:總公司 `hq`、工務所 `plant`(名稱可調整)。

### 排程與行為

- 每小時整點執行一次;容器啟動時先立刻跑一次,方便部署後驗證
- 只上傳有變動的檔案
- 站點上被刪除的檔案,鏡像中也會刪除,但舊檔會移到 `history/`,不會真的消失
- 來源目錄不存在或是空的時候**中止該次同步、不動遠端**,避免磁碟沒掛上時把備份清空
- 單次失敗(斷網、Garage 無回應)只記錄錯誤,下一個整點自動重試,不影響 `scale_server` 運作
- 每次執行在容器 log 留下開始時間、結果(成功/失敗)、傳輸檔案數

### 設定

金鑰不進 repo,放在各站主機上的 `/root/.backup.env`(權限 600):

```
BACKUP_SITE=hq
BACKUP_S3_ENDPOINT=https://s3.kmn.tw
BACKUP_S3_REGION=kmn
BACKUP_S3_BUCKET=<bucket>
BACKUP_S3_ACCESS_KEY=...
BACKUP_S3_SECRET_KEY=...
```

repo 內附 `backup/.env.example` 作為範本。

### Discord 通知(2026-11-28 追加)

- `/root/.backup.env` 設了 `BACKUP_DISCORD_WEBHOOK` 才會送;網址等同密碼,不進 repo
- `BACKUP_DISCORD_NOTIFY`:`always`(預設,每次都送)、`failure`(只送失敗)、`off`
- 成功訊息含上傳檔案數與移入 history 的舊版數;失敗訊息含原因
- 通知送不出去只記 log,不影響備份結果

### 通知頻率改為每日總結(2026-12-01 使用者要求)

- 每小時每站一則太頻繁,`BACKUP_DISCORD_NOTIFY` 新增 `daily` 並改為預設:每天 `BACKUP_DISCORD_DAILY_HOUR` 點(預設 8)送一則總結
- 總結內容:期間內備份次數、成功/失敗次數、上傳檔案數、移入 history 的舊版數、最後一次失敗的時間與原因、目前狀態
- 同日追加:`daily` 模式在開始失敗與恢復正常時各立刻送一則,連續失敗期間不重複送;`always`、`failure` 仍可選

### 實作後的修正(2026-11-28)

- 排除規則由 `config.json` 擴大為 `config.json*`:站點上有 `config.json.bak-20261128` 這類同樣含密碼的備份檔
- s3.kmn.tw 的區域名稱是 `kmn`,不是 Garage 預設的 `garage`

## 技術做法

**建議方案:在 `docker-compose.yml` 加一個 `backup` 服務,用 rclone 同步。**

- 新增 `backup/Dockerfile`(以官方 `rclone/rclone` 映像為底,支援 arm64)與 `backup/backup.sh`
- `backup.sh`:檢查來源 → `rclone sync /data :s3:<bucket>/<site>/current --backup-dir :s3:<bucket>/<site>/history/<時間戳> --exclude config.json`,
  S3 連線參數全部由環境變數帶入(provider 設為 Other、path-style、region `garage`)
- 排程用 `entrypoint.sh` 裡的迴圈:跑一次備份後睡到下一個整點。原本打算用 busybox `crond`,實作時改掉,因為迴圈直接繼承環境變數、輸出直接進 stdout,不必處理 crond 的環境與 log 轉向;用 `docker compose logs backup` 查看
- `env_file` 設為 `required: false`:主機上還沒有 `/root/.backup.env` 時,`scale_server` 與 `proxy` 仍可正常啟動
- 來源以**唯讀**掛載:`/mnt/usb1/scale_server:/data:ro`,備份程式無法改動地磅資料
- `restart: always`,與現有服務一致;不依賴 `scale_server`,互不影響
- 新增 `docs/backup.md`:部署步驟、如何看 log、如何還原(`rclone copy` 從 `current/` 或某個 `history/` 拉回)

會動到的檔案:`docker-compose.yml`、`backup/`(新增)、`docs/backup.md`(新增)、`README.MD`(加一段連結)。

**取捨**

| 方案 | 優點 | 缺點 |
| --- | --- | --- |
| compose 服務 + rclone(建議) | 設定跟著 repo 走、兩站部署方式一致、主機不用裝東西 | 多一個常駐容器(記憶體約數 MB) |
| 主機 cron/systemd timer + rclone | 最輕量 | 主機要另外裝 rclone,設定散在 repo 之外,兩站容易不一致 |
| restic 快照 | 加密、去重、可還原到任一時間點 | 還原要用 restic 才能讀,資料量這麼小沒有必要 |
| 寫進 scale_server(Node) | 不多一個容器 | 備份邏輯和地磅程式綁在一起,出錯會互相影響 |

## 驗收條件

2026-11-28 在兩站實機驗收。

- [x] 兩站 `docker compose up -d` 後,`backup` 容器啟動並立刻完成一次同步,log 顯示成功
- [x] Garage 上的 `current/` 內容與各站 `/mnt/usb1/scale_server` 一致(`rclone check` 無差異),且不含 `config.json*`
- [x] 站點新增檔案後出現在 Garage(以手動觸發備份驗證;整點排程由容器內的睡眠時間確認,未實際等到整點)
- [x] 修改或刪除一個測試檔後,舊版出現在 `history/<時間戳>/` 下
- [x] 來源目錄為空時,該次同步中止且遠端資料不變
- [x] 金鑰填錯時,log 有明確錯誤,`scale_server` 與 `proxy` 正常運作
- [x] 依 `docs/backup.md` 的步驟,能把 Garage 上的資料還原到一個空目錄
- [x] repo 內沒有任何金鑰
- [x] 備份成功與失敗各有一則 Discord 訊息送達(以腳本未回報送出失敗為準)

### 實際部署結果

| 站點 | bucket | 前綴 |
| --- | --- | --- |
| 總公司 `rpi` | `weightscale01` | `hq` |
| 預拌廠工務所 `rpi3-scale` | `weightscale02` | `hq` |

兩站各用一個 bucket,所以前綴都是 `hq` 也不會混在一起。

## 現況查核(2026-11-27)

- 兩站都連得到 `https://s3.kmn.tw`(匿名請求回 403,表示服務有回應)
- 兩站主機都沒有安裝 rclone
- **兩站的 `/mnt/usb1` 都不是掛載點**:目錄實際位於 SD 卡根分割區;工務所那台的隨身碟 `sda1`(29.5G)有插著但沒掛載
- 兩站資料量都很小:總公司 52K、工務所 32K,`weights/` 下都只有 1 個日期目錄

## 開放問題

1. ~~bucket 名稱與金鑰~~:已由使用者建立並填在各站的 `/root/.backup.env`,見上方部署結果。
2. ~~資料量異常少~~:使用者 2026-11-27 確認目前資料量正常。
3. ~~站點前綴名稱~~:兩站分用不同 bucket,前綴都填 `hq`。
4. **歷史版本保留多久**:暫不自動清除,待使用者決定。
