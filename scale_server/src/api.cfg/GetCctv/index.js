/**
 * @description 取得此站點的CCTV串流代號(不含攝影機IP與帳密)
 */
const cctv = require('../../utils/cctv');
module.exports = function(context){
    const {Config} = context.models;
    return [
        (req, res) => {
            return res.status(200).json({code: 200, data: cctv.getStreams(Config)})
        }
    ]
};
