export const TERMS_VERSION='2026-12-03';
export const usageTerms=[
  {title:'下载前，请确认你有权保存',body:'Nuvylen 是在本机运行的下载与文件管理工具。请仅下载你拥有、获得权利人许可，或依法允许下载的内容，并遵守适用法律、网站规则及授权范围。能够播放或获得链接，不代表获得复制、传播或商业使用的许可。'},
  {title:'尊重版权、隐私与访问权限',body:'请勿使用本工具侵犯著作权、个人信息或其他合法权益，不得用于非法获取、传播内容，或绕过 DRM、付费权限、账号权限及其他访问控制。本工具不提供内容资源，也不授予任何内容使用权。'},
  {title:'连接、流量与本地文件',body:'默认跟随系统网络配置；系统配置了代理时，下载可能消耗代理订阅额度。请在设置中确认连接方式、保存位置和并发数量。下载、合并会使用磁盘与网络资源；成功后的临时分片默认清理。删除成品文件的操作不可撤销，请保留重要文件的备份。'},
  {title:'本地数据与反馈',body:'任务、设置、来源页规则和使用确认记录保存在本机。任务所需的敏感请求信息通过系统凭据功能加密保存。请勿分享带签名的链接或账号凭据。目前问题反馈仅生成本地反馈单，不会自动发送；你可以查看后自行选择是否提供给开发者。点击安装组件或检查更新时，程序会连接已配置的 GitHub 发布服务；这些请求不附带你的任务记录、来源页、Cookie 或下载授权。程序不会因勾选本声明自动上传下载记录。 首次完成使用声明确认和组件安装后，默认启用每日最多一次的后台更新检查，可在设置的“关于”中关闭。检查仅请求版本信息，不自动下载安装。'},
  {title:'兼容性、风险与责任',body:'下载效果取决于网络、链接有效期、网站限制与文件格式，无法保证所有资源始终可用。遇到失败可检查设置或保存反馈。开发者应承担的责任依据适用法律及实际情况确定，本声明不排除或限制依法不得排除或限制的责任，也不影响用户依法享有的权利。'},
  {title:'第三方许可与声明更新',body:'软件包含依法使用的第三方组件，相关版权及许可说明可在设置中查看。声明有实质变更时会重新请求确认。若你不同意这些使用条件，请退出软件。'},
];
export function consentState(store){const receipt=store.getState('usage-consent');return {required:receipt?.version!==TERMS_VERSION,version:TERMS_VERSION,acceptedAt:receipt?.version===TERMS_VERSION?receipt.acceptedAt:null};}
export function acceptTerms(store,input){
  if(input?.version!==TERMS_VERSION||input?.accepted!==true||input?.readToEnd!==true)throw new Error('请阅读完整声明并主动勾选同意');
  const receipt={version:TERMS_VERSION,acceptedAt:new Date().toISOString()};store.setState('usage-consent',receipt);return consentState(store);
}
