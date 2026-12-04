// The normal distribution includes everything needed for first use.
// Keep the optional download-on-first-use edition explicitly separate.
const {build}=require('../package.json');
module.exports={
  ...build,
  extraResources:[],
  directories:{...build.directories,output:'release/lite'},
  artifactName:'Nuvylen-${version}-lite-win-x64.${ext}',
  nsis:{...build.nsis,artifactName:'Nuvylen-${version}-lite-win-x64-setup.exe'},
};
