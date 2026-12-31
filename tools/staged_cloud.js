// Same entry point and client code. Change only the deployment switch in memory.
const fs=require('node:fs'), path=require('node:path');
module.exports = () => {
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  if (!html.includes('data-session="rest"')) throw new Error('Check session rollout switch');
  return html.replace('data-session="rest"','data-session="v8"');
};
