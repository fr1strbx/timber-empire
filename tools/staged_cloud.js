// Browser fixtures only. Exercise the separately staged lease protocol against
// the rest of this checkout without loading that protocol in the public game.
const {execFileSync} = require('node:child_process');
module.exports = () => {
  console.log('Isolated lease test with js/cloud.js from 67dd1c1 (not the live REST client)');
  return execFileSync('git', ['show', '67dd1c1c875910defcfc93695589c673fa50248f:js/cloud.js'],
    {cwd:__dirname,encoding:'utf8'});
};
