/**
 * @description 取得過磅紀錄的CCTV截圖(JPEG)
 */
module.exports = function(context){
    const {Record} = context.models;
    return [
        (req, res) => {
            const {date, id, name} = req.params;
            const file = Record.snapshotFile(date, id, name);
            if (!file)
                return res.status(404).json({code: 404, message: 'not found snapshot'});
            return res.sendFile(file);
        }
    ]
};
