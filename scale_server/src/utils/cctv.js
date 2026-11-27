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

module.exports = {getStreams, capture, NAME_PATTERN};
