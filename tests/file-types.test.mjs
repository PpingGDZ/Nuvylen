import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPlayableMedia,mediaCategory} from '../shared/file-types.mjs';

test('media detection selects playback only for audio and video formats',()=>{
  assert.equal(mediaCategory({outputPath:'C:/Videos/clip.mp4'}),'video');
  assert.equal(mediaCategory({contentType:'audio/mpeg; charset=binary',title:'download.bin'}),'audio');
  assert.equal(isPlayableMedia({title:'episode.m3u8',output:'mp4',kind:'hls'}),true);
  assert.equal(isPlayableMedia({outputPath:'C:/Downloads/setup.exe'}),false);
  assert.equal(isPlayableMedia({outputPath:'C:/Downloads/setup.exe',contentType:'video/mp4'}),false);
  assert.equal(isPlayableMedia({title:'archive.zip',output:'zip'}),false);
});
