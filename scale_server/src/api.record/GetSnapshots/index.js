/**
 * @description 取得過磅紀錄的CCTV截圖清單(串流代號)
 */
module.exports = function(context){
    const {Record} = context.models;
    return [
        (req, res) => {
            const {date, id} = req.params;
            return res.status(200).json({code: 200, data: Record.snapshots(date, id)})
        }
    ]
};
