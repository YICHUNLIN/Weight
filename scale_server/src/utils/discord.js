/**
 * 過磅紀錄推送到 Discord(規格見 docs/specs/0003-record-discord-push.md)。
 * webhook 網址等同密碼,只放在站點的 config.json(DISCORD_RECORD_WEBHOOK),不進 repo。
 * 這裡的函式都不會 reject:推送失敗只記 log,不能影響過磅存檔。
 */
const fs = require('fs');
const path = require('path');
const cctv = require('./cctv');

const WEBHOOK_PATTERN = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const TIMEOUT_MS = 15000;
const RETRIES = 2;
const RETRY_DELAY_MS = 3000;
// Discord 單一附件上限遠大於此;超過代表檔案不正常,略過不傳
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

// 容器的時區是 UTC,日期與時間固定以台灣時間顯示
const TIME_FORMAT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * @description 取得此站點的 webhook,未設定或格式不對回傳 null
 * @param {*} Config
 * @returns {string|null}
 */
function getWebhook(Config) {
    const cfg = Config.getConfig('DISCORD_RECORD_WEBHOOK');
    if (!cfg || typeof cfg.value !== 'string') return null;
    const url = cfg.value.trim();
    if (!url) return null;
    if (!WEBHOOK_PATTERN.test(url)) {
        console.log('[Discord] DISCORD_RECORD_WEBHOOK 格式不對,略過推送');
        return null;
    }
    return url;
}

const weight = n => (typeof n === 'number' && isFinite(n)) ? `${n.toLocaleString('en-US')} kg` : '-';
const text = (v, fallback) => `${v === undefined || v === null ? '' : v}`.trim().slice(0, 200) || fallback;

/**
 * @description 組出 webhook 的 payload
 * @param {*} record 過磅紀錄(最新一版)
 * @param {boolean} hasPhoto
 * @returns
 */
function buildPayload(record, hasPhoto) {
    const p = TIME_FORMAT.formatToParts(new Date(record.createdAt))
        .reduce((map, part) => ({...map, [part.type]: part.value}), {});
    const net = (typeof record.number === 'number' && typeof record.empty === 'number')
        ? record.number - record.empty : undefined;
    // 和網頁一致:進場填的是來源,出場填的是目的地
    const place = record.inorout === 'INPORT' ? '來源'
        : record.inorout === 'EXPORT' ? '目的地' : '來源/目的地';
    const embed = {
        title: '🚛 過磅紀錄',
        color: 0x2e7d32,
        fields: [
            {name: '日期', value: `${p.year}-${p.month}-${p.day}`, inline: true},
            {name: '時間', value: `${p.hour}:${p.minute}:${p.second}`, inline: true},
            {name: '車號', value: text(record.car, '(未填)'), inline: true},
            {name: '貨物內容', value: text(record.item, '(未填)'), inline: true},
            {name: place, value: text(record.source_or_destination, '(未填)'), inline: true},
            // 空白欄位:讓上面兩欄和重量三欄各自成一列
            {name: '\u200b', value: '\u200b', inline: true},
            {name: '總重', value: weight(record.number), inline: true},
            {name: '空重', value: weight(record.empty), inline: true},
            {name: '淨重', value: weight(net), inline: true}
        ]
    };
    if (!hasPhoto) embed.footer = {text: '無照片'};
    // allowed_mentions:車號或品項裡就算有 @everyone 也不會真的提及
    return {embeds: [embed], allowed_mentions: {parse: []}};
}

/**
 * @description 送一次,回傳 {ok, retry, status}
 */
async function post(url, payload, photos) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    photos.forEach((photo, i) => {
        form.append(`files[${i}]`, new Blob([photo.data], {type: 'image/jpeg'}), photo.name);
    });
    try {
        const res = await fetch(url, {method: 'POST', body: form, signal: AbortSignal.timeout(TIMEOUT_MS)});
        if (res.ok) return {ok: true};
        // 429(限流)與 5xx 值得重試,其餘 4xx 重試也不會過
        return {ok: false, retry: res.status === 429 || res.status >= 500, status: res.status};
    } catch (err) {
        return {ok: false, retry: true, status: err.name || 'network error'};
    }
}

/**
 * @description 推送一則過磅紀錄,失敗會重試;帶照片被拒時退回只送文字
 * @param {string} url
 * @param {*} record
 * @param {{name: string, data: Buffer}[]} photos
 * @returns {Promise<boolean>} 是否送達
 */
async function send(url, record, photos) {
    let files = photos;
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        const result = await post(url, buildPayload(record, files.length > 0), files);
        if (result.ok) return true;
        console.log(`[Discord] 推送失敗(${result.status}),紀錄 ${record.id},第 ${attempt + 1} 次`);
        if (!result.retry) {
            if (files.length === 0) return false;
            files = [];   // 照片被拒(例如過大),改送純文字
            continue;
        }
        if (attempt < RETRIES) await sleep(RETRY_DELAY_MS);
    }
    return false;
}

/**
 * @description 讀出紀錄的CCTV截圖,依 CCTV_STREAMS 的順序;讀不到的略過
 */
function loadPhotos(models, date, id) {
    const {Record, Config} = models;
    const order = cctv.getStreams(Config);
    const rank = name => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
    return Record.snapshots(date, id)
        .sort((a, b) => rank(a) - rank(b))
        .map(name => {
            try {
                const file = Record.snapshotFile(date, id, name);
                if (!file || fs.statSync(file).size > MAX_PHOTO_BYTES) return null;
                return {name: path.basename(file), data: fs.readFileSync(file)};
            } catch (err) {
                return null;
            }
        })
        .filter(photo => photo);
}

/**
 * @description 把一筆過磅紀錄推到此站點的 Discord 頻道。沒設定 webhook 就什麼都不做。
 *              要在CCTV截圖結束之後呼叫,照片才拿得到。
 * @param {*} models context.models
 * @param {*} date 紀錄所在的日期資料夾
 * @param {*} id
 * @returns {Promise<boolean>} 是否送達(未設定也回傳 false),不會 reject
 */
async function notifyRecord(models, date, id) {
    try {
        const url = getWebhook(models.Config);
        if (!url) return false;
        const record = models.Record.get(date, id);
        if (!record) return false;
        return await send(url, record, loadPhotos(models, date, id));
    } catch (err) {
        console.log(`[Discord] 推送發生例外,紀錄 ${id}: ${err.message}`);
        return false;
    }
}

module.exports = {notifyRecord, buildPayload, getWebhook};
