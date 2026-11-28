/**
 * @description 打包下載時間區段的CCTV截圖(ZIP)
 */
const fs = require('fs');
const JSZip = require('jszip');
module.exports = function(context){
    const {Record} = context.models;
    // 與 GetRangeRecords 相同的日期區間算法,兩邊列出的紀錄才會一致
    const getDaysArray = function(s,e) {const a=[];for(const d=new Date(s);d<=new Date(e);d.setDate(d.getDate()+1)){ a.push(new Date(d).toISOString().split('T')[0]);}return a;};
    const dateReg = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
    return [
        (req, res) => {
            const {start, end, car} = req.query;
            if (!start || !end) return res.status(400).json({code: 400, message: 'start and end must be required in query'});
            if (!dateReg.test(start) || !dateReg.test(end)) return res.status(400).json({code: 400, message: 'format error, start and end must be YYYY-MM-DD'});
            Record.snapshotExports(getDaysArray(start, end), car)
                .then(list => {
                    if (list.length === 0) return res.status(404).json({code: 404, message: 'not found snapshot'});
                    const zip = new JSZip();
                    // JPEG 已經是壓縮格式,再壓一次只是浪費樹莓派的 CPU,所以只打包不壓縮
                    list.forEach(({file, name}) => zip.file(name, fs.createReadStream(file), {compression: 'STORE'}));
                    const filename = `過磅照片-${start}_${end}.zip`;
                    res.status(200).set({
                        'Content-Type': 'application/zip',
                        'Content-Disposition': `attachment; filename="snapshots-${start}_${end}.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`
                    });
                    zip.generateNodeStream({streamFiles: true})
                        .on('error', err => { console.log(`[CCTV] zip failed: ${err.message}`); res.destroy(err); })
                        .pipe(res);
                })
                .catch(err => res.status(400).json({code: 400, err}))
        }
    ]
};
