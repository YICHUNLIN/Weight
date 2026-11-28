import axios from 'axios';
import {getScaleURL,CLIENT_SECRET} from '../config'

const authConfig = () => ({
    headers: {
        'authorization-client': `Basic ${CLIENT_SECRET}`,
        'authorization': `Bearer ${localStorage.getItem('ticket')}`
    }
})

/**
 * @description 取得此站點的CCTV串流代號,沒有設定攝影機時為 []
 * @returns {Promise<string[]>}
 */
export const GetCctvStreams = () => {
    return new Promise((resolve, reject) => {
        axios.get(`${getScaleURL()}/api/cfg/cctv`, authConfig())
            .then(r => resolve(r.data.data))
            .catch(reject)
    })
}

/**
 * @description 即時影像的 WebSocket 位址(go2rtc 經 nginx 代理,瀏覽器端不含攝影機帳密)
 * @param {*} name 串流代號
 */
export const getCctvStreamURL = (name) => `${getScaleURL()}/cctv/api/ws?src=${encodeURIComponent(name)}`

/**
 * @description go2rtc 自帶的播放元件位址
 */
export const getCctvPlayerURL = () => `${getScaleURL()}/cctv/video-rtc.js`

/**
 * @description 取得過磅紀錄的截圖清單(串流代號)
 * @param {*} date
 * @param {*} id
 * @returns {Promise<string[]>}
 */
export const GetSnapshots = (date, id) => {
    return new Promise((resolve, reject) => {
        axios.get(`${getScaleURL()}/api/record/${date}/${id}/snapshots`, authConfig())
            .then(r => resolve(r.data.data))
            .catch(reject)
    })
}

/**
 * @description 打包下載日期區間的截圖(ZIP),檔名由伺服器決定。區間內沒有照片時 resolve(false)
 * @param {*} start YYYY-MM-DD
 * @param {*} end YYYY-MM-DD
 * @param {*} car 車號篩選,空字串表示不篩選
 * @returns {Promise<boolean>}
 */
export const DownloadSnapshotsZip = (start, end, car) => {
    return new Promise((resolve, reject) => {
        axios.get(`${getScaleURL()}/api/record/snapshots/zip`, {...authConfig(), params: {start, end, car: car || undefined}, responseType: 'blob'})
            .then(r => {
                // API 需要登入標頭,不能直接用連結下載,所以取回 blob 後再交給瀏覽器存檔
                const url = URL.createObjectURL(r.data);
                const a = document.createElement('a');
                a.href = url;
                a.download = `過磅照片-${start}_${end}.zip`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
                resolve(true);
            })
            .catch(err => {
                if (err.response && err.response.status === 404) return resolve(false);
                reject(err);
            })
    })
}

/**
 * @description 取得一張截圖,API 需要登入所以不能直接放在 <img src>,改回傳 object URL(用完要 revoke)
 * @param {*} date
 * @param {*} id
 * @param {*} name 串流代號
 * @returns {Promise<string>}
 */
export const GetSnapshotObjectURL = (date, id, name) => {
    return new Promise((resolve, reject) => {
        axios.get(`${getScaleURL()}/api/record/${date}/${id}/snapshots/${name}`, {...authConfig(), responseType: 'blob'})
            .then(r => resolve(URL.createObjectURL(r.data)))
            .catch(reject)
    })
}
