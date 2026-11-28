/**
 * @description 新增過磅紀錄
 */
const discord = require('../../utils/discord');
module.exports = function(context){
    const {ScaleObserveController} = context.controller;
    const {Record, Scale, Config} = context.models;
    const {} = context.models;
    let ERROR = null;
    let DATA = null;
    ScaleObserveController.regist("API-GET[/record]", (err) => {
        ERROR = err;
        DATA = null;
    }, (data) => {
        DATA = data;
        ERROR = null;
    })
    return [
        (req, res, next) => {
            // 貨物名稱
            if (!req.body.hasOwnProperty('item')) 
                return res.status(400).json({code: 400, message: 'item must be requuired in body.'});
            // 進或出
            if (!req.body.hasOwnProperty('inorout')) 
                return res.status(400).json({code: 400, message: 'inorout must be requuired in body.'});
            // 客戶
            if (!req.body.hasOwnProperty('client')) 
                return res.status(400).json({code: 400, message: 'client must be requuired in body.'});
            // 目的地或來源
            if (!req.body.hasOwnProperty('source_or_destination')) 
                return res.status(400).json({code: 400, message: 'source_or_destination must be requuired in body.'});
            // 司機
            if (!req.body.hasOwnProperty('driver')) 
                return res.status(400).json({code: 400, message: 'driver must be requuired in body.'});
            // 車號
            if (!req.body.hasOwnProperty('car')) 
                return res.status(400).json({code: 400, message: 'car must be requuired in body.'});
            // 數值
            if (!req.body.hasOwnProperty('number')) 
                return res.status(400).json({code: 400, message: 'number must be requuired in body.'});
            // 空車重
            if (!req.body.hasOwnProperty('empty')) 
                return res.status(400).json({code: 400, message: 'empty must be requuired in body.'});
            if (typeof req.body.number !== 'number')
                return res.status(400).json({code: 400, message: 'number must be a number.'}); 
            if (typeof req.body.empty !== 'number')
                return res.status(400).json({code: 400, message: 'empty must be a number.'}); 
            if ((req.body.number - req.body.empty) < 0)
                return res.status(400).json({code: 400, message: 'number error'}); 
            return next();
        },
        (req, res) => {
            delete req.body.tags;
            delete req.body.id;
            req.body.createdBy = req.loginState.id;
            const scale_enable = Config.getConfig("SCALE_ENABLE");
            if (!scale_enable.value){
                req.body.scaleInfo = {ERROR,DATA}
            }
            Record.create(req.body)
                .then(
                    ({id, date}) =>{
                        res.status(200).json({code: 200, id, date, scale: {DATA,ERROR}})
                        // 回應後才在背景擷取CCTV截圖,不讓攝影機拖慢或擋住過磅存檔;
                        // 截圖結束(不論成敗)再推到 Discord,照片才附得上
                        Record.captureSnapshots(date, id).catch(console.log)
                            .then(() => discord.notifyRecord(context.models, date, id))
                            .catch(console.log)
                    }             
                )
                .catch(err => res.status(400).json({code: 400, err}))
        }
    ]
};