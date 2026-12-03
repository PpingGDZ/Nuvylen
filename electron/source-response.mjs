// Inspect a small prefix only. A file extension and HTTP 200 do not prove that
// an origin returned the requested file rather than its login/error response.
const binaryExtensions=/^(mp4|m4v|m4a|mov|mkv|webm|avi|mp3|aac|flac|wav|ogg|ts|m3u8|mpd|ism|exe|msi|apk|zip|7z|rar|pdf|png|jpg|jpeg|gif|webp)$/i;
const extensionOf=value=>String(value||'').match(/\.([a-z0-9]{1,12})$/i)?.[1]||'';

export function hasMp4Header(data){
  return data.length>=12&&Buffer.from(data.subarray(4,8)).toString('ascii')==='ftyp';
}

export function assertSourceBody(data,{url,fileName='',contentType='',extension='',requireMp4=false}={}){
  if(hasMp4Header(data))return;
  if(requireMp4)throw Object.assign(new Error('媒体节点未返回可确认的 MP4 文件头。'),{code:'SOURCE_NOT_MP4'});
  const text=new TextDecoder().decode(data.subarray(0,8192)).replace(/^\uFEFF/,'').trimStart();
  if(text.startsWith('#EXTM3U')||/<(?:MPD|SmoothStreamingMedia)[\s>]/i.test(text))return;
  let pathname=new URL(url).pathname;try{pathname=decodeURIComponent(pathname);}catch{}
  const binary=binaryExtensions.test(extension)||binaryExtensions.test(extensionOf(pathname))||binaryExtensions.test(extensionOf(fileName))||/^(?:video|audio)\//i.test(contentType);
  if(binary&&!data.length)throw Object.assign(new Error('服务器返回空内容，未保存成品。请重新获取有效下载链接。'),{code:'SOURCE_EMPTY_RESOURCE'});
  const html=/^(?:(?:<!--[\s\S]*?-->|<\?xml[^>]*\?>)\s*)*(?:<!doctype\s+html|<(?:html|head|body|script|title|meta|div))\b/i.test(text);
  let json=false;
  if(/^[\[{]/.test(text))try{JSON.parse(text);json=true;}catch{json=/^\{\s*"(?:error|message|code|status|success)"\s*:/.test(text);}
  const errorDocument=html||json||/^(?:<\?xml\b|<Error[\s>]|Access\s*Denied\b|Forbidden\b|Unauthorized\b|Signature(?:DoesNotMatch|Expired)\b|Token\s+(?:expired|invalid)\b)/i.test(text);
  if(binary&&errorDocument)throw Object.assign(new Error('服务器返回了网页或错误信息，未返回所需文件。请检查来源页、登录状态，或重新获取下载链接。'),{code:'SOURCE_ERROR_DOCUMENT'});
  if(/^(m3u8|mpd|ism)$/i.test(extensionOf(pathname))||/^(m3u8|mpd|ism)$/i.test(extensionOf(fileName)))throw Object.assign(new Error('服务器返回的内容不是有效播放清单。请重新获取资源链接后重试。'),{code:'SOURCE_INVALID_MANIFEST'});
  // Explicit HTML files/attachments are ordinary files; a playback page pasted
  // in place of a media URL still gets the existing actionable explanation.
  if(html&&!/\.html?$/i.test(pathname)){
    if(!/\.html?$/i.test(fileName))throw Object.assign(new Error('这是网页地址。请粘贴视频资源链接；网页自动嗅探将在后续版本提供。'),{code:'SOURCE_WEB_PAGE'});
  }
}
