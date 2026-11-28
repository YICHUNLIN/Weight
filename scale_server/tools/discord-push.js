/**
 * 手動把一筆既有的過磅紀錄推到 Discord,用來驗證 webhook 設定或補推。
 * 用法(在站點上):
 *   sudo docker compose exec scale_server node tools/discord-push.js <日期資料夾 YYYY-MM-DD> <紀錄 id>
 * 只載入 Record 與 Config 兩個 model,不會碰地磅串口。
 */
const [date, id] = process.argv.slice(2);
if (!date || !id) {
    console.log('用法: node tools/discord-push.js <YYYY-MM-DD> <id>');
    process.exit(2);
}
const context = {storageRoot: process.cwd() + '/data', models: {}};
context.models.Config = require('../src/model/Config')(context);
context.models.Record = require('../src/model/Record')(context);
const discord = require('../src/utils/discord');

if (!discord.getWebhook(context.models.Config)) {
    console.log('沒有設定 DISCORD_RECORD_WEBHOOK(或格式不對),未推送');
    process.exit(1);
}
if (!context.models.Record.get(date, id)) {
    console.log(`找不到紀錄 ${date}/${id}`);
    process.exit(1);
}
discord.notifyRecord(context.models, date, id).then(ok => {
    console.log(ok ? '已送達' : '推送失敗,見上方訊息');
    process.exit(ok ? 0 : 1);
});
