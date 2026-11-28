import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { GetCctvStreams, getCctvStreamURL, getCctvPlayerURL } from '../../action/cctv';

const TAG = 'scale-cctv-video';
// 畫面超過這段時間沒有前進,就視為斷線並強制重連
const STALL_MS = 8000;
// 播放元件載入失敗(go2rtc 還沒起來)時,隔這段時間再試
const RETRY_MS = 5000;

let playerLoader = null;

/**
 * 載入 go2rtc 自帶的 video-rtc.js 並註冊成自訂元素。
 * 在執行時從站點載入而不是打包進來,播放端才會和站點上的 go2rtc 版本一致。
 */
const loadPlayer = () => {
  if (customElements.get(TAG)) return Promise.resolve();
  if (!playerLoader) {
    // 加上時間參數:瀏覽器會記住失敗的 import,不換網址就無法重試
    const url = `${getCctvPlayerURL()}?t=${Date.now()}`;
    playerLoader = import(/* webpackIgnore: true */ url)
      .then(({ VideoRTC }) => {
        class ScaleCctvVideo extends VideoRTC {
          constructor() {
            super();
            // 只用同一條 WebSocket 能走的模式(經 nginx 與 Tailscale 都通),不用 WebRTC。
            // 優先 MSE(H.264);攝影機只給得出 JPEG/MJPEG 時,go2rtc 會回錯誤,播放元件自動退到 mjpeg
            this.mode = 'mse,mjpeg';
            this.media = 'video';
            this.RECONNECT_TIMEOUT = RETRY_MS;
          }
          oninit() {
            super.oninit();
            this.video.controls = false;
            this.video.muted = true;
            this.video.style.display = 'block';
            this.video.style.objectFit = 'contain';
          }
        }
        if (!customElements.get(TAG)) customElements.define(TAG, ScaleCctvVideo);
      })
      .catch(err => {
        playerLoader = null;
        throw err;
      });
  }
  return playerLoader;
};

const Stream = ({ name }) => {
  const box = useRef(null);
  // connecting | live | error
  const [state, setState] = useState('connecting');

  useEffect(() => {
    let el = null;
    let timer = null;
    let retry = null;
    let stopped = false;
    let lastTime = -1;
    let lastPoster = '';
    let lastProgress = Date.now();

    const watch = () => {
      // 分頁在背景時播放元件會自己斷線省資源,不算異常
      if (document.hidden) {
        lastProgress = Date.now();
        return;
      }
      // MSE 模式看播放時間有沒有前進;mjpeg 模式每一格是換 poster,播放時間不會動
      const t = el.video ? el.video.currentTime : 0;
      const poster = el.video ? el.video.poster : '';
      if (t !== lastTime || poster !== lastPoster) {
        lastTime = t;
        lastPoster = poster;
        lastProgress = Date.now();
        if (t > 0 || poster) setState('live');
        return;
      }
      if (Date.now() - lastProgress > STALL_MS) {
        setState('error');
        lastProgress = Date.now();
        // 關掉連線讓播放元件走自己的重連流程
        if (el.ws) el.ws.close();
      }
    };

    const start = () => {
      loadPlayer()
        .then(() => {
          if (stopped || !box.current) return;
          el = document.createElement(TAG);
          el.style.display = 'block';
          el.style.width = '100%';
          el.style.height = '100%';
          el.src = getCctvStreamURL(name);
          box.current.appendChild(el);
          lastProgress = Date.now();
          timer = setInterval(watch, 1000);
        })
        .catch(err => {
          console.log(err);
          if (stopped) return;
          setState('error');
          retry = setTimeout(start, RETRY_MS);
        });
    };
    start();

    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(retry);
      if (el) el.remove();
    };
  }, [name]);

  return (
    <Box sx={{ position: 'relative', flex: '1 1 240px', minWidth: 0, aspectRatio: '16 / 9', backgroundColor: '#000', borderRadius: 1, overflow: 'hidden' }}>
      <Box ref={box} sx={{ width: '100%', height: '100%' }} />
      {state !== 'live' ? (
        <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.65)' }}>
          <Typography sx={{ color: '#fff' }}>
            {state === 'error' ? '無法取得影像' : '影像連線中…'}
          </Typography>
        </Box>
      ) : null}
    </Box>
  );
};

/**
 * 取得此站點的CCTV串流代號;沒有設定攝影機或取得失敗都是 [],畫面就不會多出任何東西。
 */
export const useCctvStreams = () => {
  const [streams, setStreams] = useState([]);
  useEffect(() => {
    GetCctvStreams()
      .then(s => setStreams(Array.isArray(s) ? s : []))
      .catch(console.log);
  }, []);
  return streams;
};

/**
 * CCTV 即時影像,多支攝影機依設定順序並排。streams 為空時不顯示任何東西。
 */
export default function CctvView({ streams, sx }) {
  if (!streams || streams.length === 0) return null;
  return (
    // 每支鏡頭最寬 640px:頁面上下排列時不讓影像撐滿整頁寬、把下方的清單推出畫面
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', width: '100%', maxWidth: `${streams.length * 640}px`, ...sx }}>
      {streams.map(name => <Stream key={`cctv_${name}`} name={name} />)}
    </Box>
  );
}
