# CCTV:只開放播放需要的兩個路徑,不開放 go2rtc 的管理介面與其他 API。
# 由 nginx.conf 的兩個 server 區塊 include(副檔名不是 .conf,不會被 nginx 當成獨立設定載入)。

# 即時影像(MSE over WebSocket)
location = /cctv/api/ws {
    proxy_pass http://go2rtc:1984/api/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $http_host;
    proxy_read_timeout 1h;
    proxy_buffering off;
}

# go2rtc 自帶的播放元件,前端在執行時載入
location = /cctv/video-rtc.js {
    proxy_pass http://go2rtc:1984/video-rtc.js;
    add_header Access-Control-Allow-Origin *;
}

location /cctv/ {
    return 404;
}
