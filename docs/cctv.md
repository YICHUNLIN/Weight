# CCTV 設定(站點操作手冊)

過磅頁面的即時影像與存檔截圖,規格見 [specs/0001-cctv-live-view.md](specs/0001-cctv-live-view.md)。

## 運作方式

```
攝影機 --RTSP 或 HTTP JPEG--> go2rtc 容器 --WebSocket(MSE,不行則 MJPEG)--> nginx /cctv/ --> 瀏覽器
                      \--JPEG 單張--> scale_server --> data/weights/<日期>/<id>/cctv_<代號>.jpg
```

- 攝影機的 IP、帳號、密碼**只**寫在站點主機的 `/mnt/usb1/go2rtc/go2rtc.yaml`,不進 repo,瀏覽器也拿不到。
- scale_server 與前端只認得「串流代號」(例如 `scale1`)。
- 沒有設定 `CCTV_STREAMS` 的站點,網頁不會出現任何影像或照片相關的東西。

## 設定步驟

以下在站點的樹莓派上操作(連線方式見站點文件)。

### 1. 確認樹莓派連得到攝影機

```bash
timeout 3 bash -c '</dev/tcp/攝影機IP/554' && echo 通 || echo 不通
```

攝影機與樹莓派不同網段時(例如攝影機在 192.168.10.x、樹莓派在 192.168.0.x),要靠路由器互通。

### 2. 建立 go2rtc 設定檔

```bash
sudo mkdir -p /mnt/usb1/go2rtc
sudo nano /mnt/usb1/go2rtc/go2rtc.yaml
sudo chmod 600 /mnt/usb1/go2rtc/go2rtc.yaml
```

```yaml
streams:
  scale1: rtsp://帳號:密碼@攝影機IP:554/路徑
  # 第二支鏡頭就再加一行,代號自訂(只能用英數字、底線、減號)
  # scale2: rtsp://帳號:密碼@另一支IP:554/路徑
```

- 密碼有特殊字元(`@ : / # ?` 等)要做 URL 編碼,例如 `@` 寫成 `%40`。
- 請用**子碼流**且編碼為 **H.264**。H.265 多數瀏覽器不能播;若攝影機只有 H.265,
  可寫成 `ffmpeg:rtsp://...#video=h264` 讓 go2rtc 轉碼,但樹莓派 3 的 CPU 負擔會明顯增加。
- RTSP 路徑依廠牌而異,以設備說明書或實測為準。
- **攝影機的 RTSP 不能用時,可以改用 HTTP 來源**。go2rtc 會反覆抓單張 JPEG 組成影像,網頁自動改用 MJPEG 模式播放,
  存檔截圖也照常運作:
  ```yaml
  streams:
    scale1: http://帳號:密碼@攝影機IP:埠/單張JPEG的網址
  ```

### AVTECH AVM2451(預拌廠工務所,2026-11-28 實測)

- RTSP(`/live/h264`,埠 554 與 88)帳密驗證與 SETUP、PLAY 都回 200,但攝影機隨即斷線、不送畫面,
  go2rtc 與 ffmpeg(TCP、UDP)結果相同,原因未查明。
- 改用 HTTP 單張 JPEG:`http://帳號:密碼@攝影機IP:88/cgi-bin/guest/Video.cgi?media=JPEG`,
  1280x720、每張約 100 KB,經 go2rtc 約每秒 6 張。
- 同一支 CGI 的 `media=MJPEG` 雖然每秒 27 張,但只有 352x240,不採用。

### 3. 告訴 scale_server 有哪些鏡頭

編輯 `/mnt/usb1/scale_server/config.json`,加入(代號要和 `go2rtc.yaml` 一致,逗號分隔,順序就是畫面上的排列順序):

```json
"CCTV_STREAMS": {"value": "scale1", "type": "string"}
```

### 4. 更新並啟動

```bash
cd /home/jarvis/Weight
git pull
sudo docker compose up -d --build
```

之後只改 `go2rtc.yaml` 時:`sudo docker compose restart go2rtc`;只改 `config.json` 不必重啟。

### 總公司(2026-11-28 實測)

兩支鏡頭,`CCTV_STREAMS` 為 `scale1,scale2`,頁面左右並排。

- `scale1`:AVTECH AVM2451,與預拌廠同型,RTSP 同樣握手後即斷線,改用 HTTP 單張 JPEG。
  但這支每張要約 1.1 秒(預拌廠那支 0.13 秒),即時影像約每秒 1 張,原因未查明。
  若要流暢可改用 `media=MJPEG`(每秒約 28 張,但只有 352x240,存檔照片也會變小)。
- `scale2`:登入提示格式像大華(Dahua)系列,RTSP 路徑 `/cam/realmonitor?channel=1&subtype=1`(子碼流,704x480)。
  主、子碼流都是 **H.265**,所以經 ffmpeg 轉成 H.264:
  ```yaml
  scale2: "ffmpeg:rtsp://帳號:密碼@攝影機IP:554/cam/realmonitor?channel=1&subtype=1#video=h264"
  ```
  整行要加引號,否則 YAML 會把 `#video=h264` 當成註解。
  有人開著頁面時,子碼流轉碼約佔樹莓派 4 一顆核心的 45%;主碼流(`subtype=0`,1280x720)約 110%,未採用。
  到攝影機設定頁把編碼改成 H.264 就不必轉碼,也能直接用主碼流。

## 驗證

```bash
# go2rtc 有沒有讀到設定、連攝影機有沒有錯誤
sudo docker compose logs --tail 30 go2rtc

# 直接跟 go2rtc 要一張圖,成功會印出檔案大小
sudo docker compose exec go2rtc sh -c "wget -qO /tmp/f.jpg 'http://127.0.0.1:1984/api/frame.jpeg?src=scale1' && ls -l /tmp/f.jpg"
```

接著開網頁:

1. 「今日過磅」地磅狀態卡右側出現即時影像,「新增過磅紀錄」對話框上方也有。
2. 新增一筆紀錄,幾秒後按該列的相機圖示,看得到存檔當下的照片。
3. 「歷史紀錄」每列也有相機圖示(補件的紀錄沒有)。

## 打包下載照片

「歷史紀錄」頁面的「下載照片」按鈕,會把目前起訖日期(加上車號搜尋)範圍內的照片打包成一個 ZIP,
已刪除的紀錄不含。規格見 [specs/0002-cctv-photo-zip-export.md](specs/0002-cctv-photo-zip-export.md)。

檔名格式:`YYYY-MM-DD-hh-mm-ss+車輛+總重-CAM1.jpg`

- 時間是紀錄的建立時間,固定以台灣時間表示。
- `CAM1`、`CAM2` 依 `CCTV_STREAMS` 的順序編號。**調換 `CCTV_STREAMS` 的順序會讓舊照片的 CAM 編號跟著變**;
  照片的代號已不在設定裡時,檔名直接用原本的代號(例如 `-scale3`)。
- 日期區間的算法與歷史紀錄清單相同,是以伺服器資料夾的日期(UTC)為準,
  所以台灣時間凌晨 0 點到 8 點的紀錄會歸在前一天;清單上看得到的,打包就會有。

## 常見狀況

| 現象 | 可能原因 |
|------|----------|
| 一直顯示「無法取得影像」 | `go2rtc.yaml` 的帳密或 RTSP 路徑錯誤;樹莓派連不到攝影機;看 `docker compose logs go2rtc` |
| 有截圖但即時影像是黑的 | 串流是 H.265,改用 H.264 子碼流,或改用上面的 HTTP JPEG 來源 |
| 頁面完全沒有影像區塊 | `config.json` 沒有 `CCTV_STREAMS`,或代號含不允許的字元 |
| 按相機圖示顯示「沒有照片」 | 該筆建立時攝影機斷線、建立於啟用 CCTV 之前,或是補件紀錄;`docker compose logs scale_server` 找 `[CCTV] snapshot failed` |

## 注意事項

- `/cctv/` 沒有登入驗證:同區網或 Tailscale 內知道網址的人都能看即時影像。存檔照片的 API 則需要登入。
- nginx 只代理即時影像與播放元件兩個路徑,go2rtc 的管理介面沒有對外開放。
- 截圖不會自動清除,存在 `/mnt/usb1/scale_server/weights/` 各筆紀錄的資料夾內。
