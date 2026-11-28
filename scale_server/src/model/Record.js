const fs = require('fs');
const cctv = require('../utils/cctv');

function Record(context){
    this.context = context;
    this.path = `${context.storageRoot}/weights`
    if (!fs.existsSync(this.path))
        fs.mkdirSync(this.path)
}

/**
 * @description 確認Record是不是某使用者的,只有Owner能夠更改自己
 * @param {*} date 
 * @param {*} id 
 * @param {*} userId 
 */
Record.prototype.checkOwner = function(date, id, userId){
    const file = `${this.path}/${date}/${id}/metadata.json`;
    if (!fs.existsSync(file)) return false
    const data = JSON.parse(fs.readFileSync(file));
    const last = data[data.length - 1];
    return last.createdBy === userId;
}

/**
 * @description 新增
 * @param {*} data 
 * @returns 
 */
Record.prototype.create = function(data){
    const {DailyConfig} = this.context.models;
    return new Promise((resolve, reject) => {
        const time = new Date();
        const date = time.toISOString().split('T')[0];
        const p = `${this.path}/${date}`;
        if (!fs.existsSync(p))
            fs.mkdirSync(p)
        const d = {id: time.getTime(),...data, createdAt: time};
        fs.mkdirSync(`${p}/${d.id}`)
        fs.writeFileSync(`${p}/${d.id}/metadata.json`, JSON.stringify([d]))
        if (data.config && data.config.carInfo){
            DailyConfig.update(date, {[data.car]:{empty: data.empty, driver: data.driver}})
                .then(r => {
                    return resolve({id: d.id, date, message: 'save car config'})
                }).catch(reject)
        } else return resolve({id: d.id, date});
    })
}

/**
 * @description 新增補件資料
 * @param {*} date 
 * @param {*} data 
 * @returns 
 */
Record.prototype.createSupplementary = function(date, data){
    return new Promise((resolve, reject) => {
        const time = new Date();
        const p = `${this.path}/${date}`;
        if (!fs.existsSync(p))
            fs.mkdirSync(p)
        const d = {id: time.getTime(),...data,time:data.ptime, createdAt: time};
        fs.mkdirSync(`${p}/${d.id}`)
        fs.writeFileSync(`${p}/${d.id}/metadata.json`, JSON.stringify([d]))
        return resolve({id: d.id, date});
    })
}


/**
 * @description 紀錄的資料夾,date 或 id 格式不對(防止路徑跳脫)或不存在時回傳 null
 * @param {*} date YYYY-MM-DD
 * @param {*} id
 * @returns
 */
Record.prototype.dir = function(date, id){
    if (!/^\d{4}-\d{2}-\d{2}$/.test(`${date}`) || !/^\d+$/.test(`${id}`)) return null;
    const p = `${this.path}/${date}/${id}`;
    return fs.existsSync(p) ? p : null;
}

/**
 * @description 取得單筆紀錄的最新一版,不存在回傳 null
 * @param {*} date YYYY-MM-DD
 * @param {*} id
 * @returns
 */
Record.prototype.get = function(date, id){
    const p = this.dir(date, id);
    if (!p || !fs.existsSync(`${p}/metadata.json`)) return null;
    const data = JSON.parse(fs.readFileSync(`${p}/metadata.json`));
    return data[data.length - 1] || null;
}

/**
 * @description 擷取CCTV截圖存到紀錄的資料夾,不更動 metadata.json
 * @param {*} date
 * @param {*} id
 * @returns
 */
Record.prototype.captureSnapshots = function(date, id){
    const p = this.dir(date, id);
    const streams = cctv.getStreams(this.context.models.Config);
    if (!p || streams.length === 0) return Promise.resolve([]);
    return cctv.capture(streams, p);
}

/**
 * @description 紀錄有哪些CCTV截圖,回傳串流代號
 * @param {*} date
 * @param {*} id
 * @returns {string[]}
 */
Record.prototype.snapshots = function(date, id){
    const p = this.dir(date, id);
    if (!p) return [];
    return fs.readdirSync(p)
        .map(f => /^cctv_([A-Za-z0-9_-]+)\.jpg$/.exec(f))
        .filter(m => m)
        .map(m => m[1]);
}

/**
 * @description CCTV截圖的檔案路徑,不存在回傳 null
 * @param {*} date
 * @param {*} id
 * @param {*} name 串流代號
 * @returns
 */
Record.prototype.snapshotFile = function(date, id, name){
    const p = this.dir(date, id);
    if (!p || !cctv.NAME_PATTERN.test(`${name}`)) return null;
    const file = `${p}/cctv_${name}.jpg`;
    return fs.existsSync(file) ? file : null;
}

/**
 * @description 列出日期區間內所有CCTV截圖與打包用的檔名,不含已刪除的紀錄
 * @param {*} range array of date
 * @param {*} car 車號篩選(包含即符合),空值表示不篩選
 * @returns {Promise<{file: string, name: string}[]>}
 */
Record.prototype.snapshotExports = function(range, car){
    const streams = cctv.getStreams(this.context.models.Config);
    return this.findByRange(range).then(result => {
        const used = {};
        const list = [];
        Object.keys(result).sort().forEach(date => {
            result[date]
                .filter(d => !car || `${d.car || ''}`.includes(car))
                .forEach(d => {
                    this.snapshots(date, d.id).forEach(stream => {
                        let name = cctv.exportName(d, stream, streams);
                        // 同一秒、同車號、同總重會撞名,後面的加上 -2、-3
                        used[name] = (used[name] || 0) + 1;
                        if (used[name] > 1) name = `${name}-${used[name]}`;
                        list.push({file: this.snapshotFile(date, d.id, stream), name: `${name}.jpg`});
                    })
                })
        })
        return list;
    })
}

Record.prototype.saveChunk = function(id, date, data) {
    return new Promise((resolve, reject) => {
        const p = `${this.path}/${date}`;
        const time = new Date();
        fs.writeFileSync(`${p}/${id}/chunk.json`, JSON.stringify({data, createdAt: time}));
        return resolve(time)
    })
}

/**
 * @description 根據車號及日期取得資料
 * @param {*} car 
 * @param {*} targetDate 
 * @returns 
 */
Record.prototype.findByCarAndDate = function(car,targetDate){
    return new Promise((resolve, reject) => {
        const result = fs.readdirSync(this.path)
            .filter(date => date === targetDate)
            .reduce((map, date) => {
                const p = `${this.path}/${date}`
                const data = fs.readdirSync(p)
                    .map(dir => JSON.parse(fs.readFileSync(`${p}/${dir}/metadata.json`)))
                    .filter(d => {
                        const last = d[d.length - 1];
                        if (!last.hasOwnProperty("tags")) return true;
                        if (last.tags.includes("delete")) return false;
                        if(last.car === car) return true;
                        return false;
                    });
                return {...map, [date]: data}
            }, {})
        resolve(result)
    })
}

/**
 * @description 搜尋 不包含Delete資料
 * @param {*} query ?date=
 * @returns 
 */
Record.prototype.find = function(query){
    return new Promise((resolve, reject) => {
        const result = fs.readdirSync(this.path)
            .filter(date => {
                if (query.date && date.includes(query.date)) return true;
                if (query.date && !date.includes(query.date)) return false;
                return true;
            })
            .reduce((map, date) => {
                const p = `${this.path}/${date}`
                const d = fs.readdirSync(p)
                    .map(file => JSON.parse(fs.readFileSync(`${p}/${file}/metadata.json`)))
                    .filter(d => {
                        const last = d[d.length - 1];
                        if (last.hasOwnProperty("tags") && last.tags.includes("delete")) 
                            return false;
                        return true;
                    })
                return {...map, [date]: d}
            }, {})
        resolve(result)
    })
}

Record.prototype.findSupplementary = function() {
    return new Promise((resolve, reject) => {
        const result = fs.readdirSync(this.path)
            .reduce((map, date) => {
                const p = `${this.path}/${date}`
                const d = fs.readdirSync(p)
                    .map(file => JSON.parse(fs.readFileSync(`${p}/${file}/metadata.json`)))
                    .filter(d => {
                        const last = d[d.length - 1];
                        if (last.hasOwnProperty("tags") && last.tags.includes("delete")) 
                            return false;
                        if (last.mode !== 'supplementary') return false
                        return true;
                    })
                    .map(d => d[d.length-1])
                if (d.length === 0) return map
                return {...map, [date]: d}
            }, {})
        resolve(result)
    })
}


/**
 * @description 根據 range 找資料,不含deleted
 * @param {*} range array of date
 * @returns 
 */
Record.prototype.findByRange = function(range){
    return new Promise((resolve, reject) => {
        const result = fs.readdirSync(this.path)
            .filter(date => range.includes(date))
            .reduce((map, date) => {
                const p = `${this.path}/${date}`
                const d = fs.readdirSync(p)
                    .map(file => JSON.parse(fs.readFileSync(`${p}/${file}/metadata.json`)))
                    .filter(d => {
                        const last = d[d.length - 1];
                        if (last.hasOwnProperty("tags") && last.tags.includes("delete")) 
                            return false;
                        return true;
                    })
                    .map(d => d[d.length-1])
                return {...map, [date]: d}
            }, {})
        resolve(result)
    })
}


/**
 * @description 取得被刪除的資料
 * @param {*} query ?date=
 * @returns 
 */
Record.prototype.findDeleted = function(){
    return new Promise((resolve, reject) => {
        const result = fs.readdirSync(this.path)
            .reduce((map, date) => {
                const p = `${this.path}/${date}`
                const d = fs.readdirSync(p)
                    .map(file => JSON.parse(fs.readFileSync(`${p}/${file}/metadata.json`)))
                    .filter(d => {
                        const last = d[d.length - 1];
                        if (last.hasOwnProperty("tags") && last.tags.includes("delete")) 
                            return true;
                        return false;
                    })
                return {...map, [date]: d}
            }, {})
        resolve(result)
    })
}

/**
 * @description 刪除
 * @param {*} date 
 * @param {*} id 
 * @returns 
 */
Record.prototype.delete = function(date, id){
    return new Promise((resolve, reject) => {
        const file = `${this.path}/${date}/${id}/metadata.json`;
        if (!fs.existsSync(file))
            return reject({message: 'not found file'});
        const data = JSON.parse(fs.readFileSync(file));
        let last = {...data[data.length - 1]};
        if (last.tags && last.tags.includes("delete"))
            return reject({message: 'delete failed, already be deleted'});
        if (last.tags) {
            last.tags = `${last.tags},delete`;
        }
        else {
            last.tags = "delete"
        }
        last.lastUpdatedAt = new Date();
        fs.writeFileSync(file, JSON.stringify([...data, last]));
        return resolve(last);
    })
}

/**
 * @description 取消刪除
 * @param {*} date 
 * @param {*} id 
 * @returns 
 */
Record.prototype.undoDelete = function(date, id){
    return new Promise((resolve, reject) => {
        const file = `${this.path}/${date}/${id}/metadata.json`;
        if (!fs.existsSync(file))
            return reject({message: 'not found file'});
        const data = JSON.parse(fs.readFileSync(file));
        let last = {...data[data.length - 1]};
        if (!last.hasOwnProperty("tags"))
            return reject({message: 'undo delete failed, not be deleted A'});
        if (last.tags && !last.tags.includes("delete"))
            return reject({message: 'undo delete failed, not be deleted B'});
        last.tags = last.tags.split(',').filter(p => p !== "delete").join(',');
        last.lastUpdatedAt = new Date();
        fs.writeFileSync(file, JSON.stringify([...data, last]));
        return resolve(last)
    })
}

/**
 * @description 更新
 * @param {*} date 
 * @param {*} id 
 * @param {*} content 
 * @returns 
 */
Record.prototype.update = function(date, id, content) {
    return new Promise((resolve, reject) => {
        const file = `${this.path}/${date}/${id}/metadata.json`;
        if (!fs.existsSync(file))
            return reject({message: 'not found file'});
        const data = JSON.parse(fs.readFileSync(file));
        const last = {...data[data.length - 1]};
        const newData = {...last, ...content, lastUpdatedAt: new Date()};
        fs.writeFileSync(file, JSON.stringify([...data, newData]));
        return resolve(last)
    })
}


module.exports = function (context) { 
    return new Record(context);
};