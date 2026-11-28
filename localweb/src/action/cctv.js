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
