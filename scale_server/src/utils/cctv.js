/**
 * CCTV:攝影機清單與存檔截圖。
 * 影像由 go2rtc 容器提供(見 docker-compose.yml 與 docs/cctv.md),
 * 這裡只知道串流代號,不經手攝影機的 IP 與帳密。
 */
const fs = require('fs');
const axios = require('axios');

const GO2RTC_URL = process.env.GO2RTC_URL || 'http://go2rtc:1984';
const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
const SNAPSHOT_TIMEOUT_MS = 15000;

/**
 * @description 取得此站點設定的串流代號,config.json 的 CCTV_STREAMS(逗號分隔),未設定回傳 []
 * @param {*} Config
 * @returns {string[]}
 */
function getStreams(Config) {
    const cfg = Config.getConfig('CCTV_STREAMS');
    if (!cfg || typeof cfg.value !== 'string') return [];
    return cfg.value
        .split(',')
        .map(s => s.trim())
        .filter(s => NAME_PATTERN.test(s));
}

/**
 * @description 每支攝影機擷取一張 JPEG 存到 dir,檔名 cctv_<代號>.jpg。
 *              單支失敗不影響其他支,也不會 reject。
 * @param {string[]} streams
 * @param {string} dir
 * @returns {Promise<{name: string, ok: boolean, message?: string}[]>}
 */
function capture(streams, dir) {
    return Promise.all(streams.map(name =>
        axios.get(`${GO2RTC_URL}/api/frame.jpeg`, {
            params: {src: name},
            responseType: 'arraybuffer',
            timeout: SNAPSHOT_TIMEOUT_MS
        }).then(r => {
            fs.writeFileSync(`${dir}/cctv_${name}.jpg`, Buffer.from(r.data));
            return {name, ok: true};
        }).catch(err => {
            console.log(`[CCTV] snapshot failed: ${name}: ${err.message}`);
            return {name, ok: false, message: err.message};
        })
    ));
}

// 檔名裡的時間固定用台灣時間:容器的時區是 UTC,不能靠系統設定
const FILE_TIME_FORMAT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
});

/**
 * @description 打包下載用的照片檔名(不含副檔名):YYYY-MM-DD-hh-mm-ss+車輛+總重-CAM1
 * @param {*} record 過磅紀錄(最新一版)
 * @param {string} stream 照片的串流代號
 * @param {string[]} streams 站點目前的串流代號,順序決定 CAM 編號
 * @returns {string}
 */
function exportName(record, stream, streams) {
    const p = FILE_TIME_FORMAT.formatToParts(new Date(record.createdAt))
        .reduce((map, part) => ({...map, [part.type]: part.value}), {});
    const time = `${p.year}-${p.month}-${p.day}-${p.hour}-${p.minute}-${p.second}`;
    // 檔名不能用的字元換成底線,否則 ZIP 在 Windows 解不開或被當成子資料夾
    const car = `${record.car || ''}`.trim().replace(/[\/\\:*?"<>|\x00-\x1f]/g, '_') || '無車號';
    const index = streams.indexOf(stream);
    // 照片的代號已不在目前設定裡(換過鏡頭)時沒有編號可用,直接用原本的代號
    const cam = index >= 0 ? `CAM${index + 1}` : stream;
    return `${time}+${car}+${record.number}-${cam}`;
}

module.exports = {getStreams, capture, exportName, NAME_PATTERN};
