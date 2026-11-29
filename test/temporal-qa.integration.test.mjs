import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspectTemporalMotion } from '../enterprise/temporal-qa.mjs';
const root=mkdtempSync(join(tmpdir(),'jem-motion-'));
test.after(()=>rmSync(root,{recursive:true,force:true}));
function clip(name, source, seconds=4){
 const path=join(root,name+'.mp4');
 const r=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i',source,'-t',String(seconds),'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',path],{encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr);return path;
}
test('moving synthetic video passes temporal screening but not release or identity',()=>{
 const r=inspectTemporalMotion(clip('motion','testsrc2=s=320x180:r=12'));
 assert.equal(r.motionScreenPassed,true); assert.equal(r.actualModelInferenceVerified,false);assert.equal(r.characterIdentityVerified,false);assert.equal(r.publishAuthorized,false);assert.equal(r.sampledFrames,16);assert.match(r.sha256,/^[a-f0-9]{64}$/);
});
test('static synthetic MP4 fails temporal screening',()=>{
 const r=inspectTemporalMotion(clip('static','color=yellow:s=320x180:r=12'));
 assert.equal(r.motionScreenPassed,false);assert.equal(r.activeRatio,0);
});
test('symlink is rejected',()=>{
 const path=join(root,'link.mp4');symlinkSync(clip('link-target','color=yellow:s=320x180:r=12'),path);assert.throws(()=>inspectTemporalMotion(path),/MEDIA_TYPE_OR_SIZE_DENIED/);
});
test('invalid media is rejected',()=>{
 const path=join(root,'invalid.mp4');writeFileSync(path,'not a movie');assert.throws(()=>inspectTemporalMotion(path),/MEDIA_DECODE_DENIED/);
});

test('extended frozen tail fails despite initial motion',()=>{
 const path=join(root,'frozen-tail.mp4');
 const r=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=12','-t','4','-vf','trim=duration=1,tpad=stop_mode=clone:stop_duration=3','-c:v','libx264','-threads','1','-pix_fmt','yuv420p',path],{encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr);
 const result=inspectTemporalMotion(path);
 assert.equal(result.motionScreenPassed,false);
 assert.ok(result.longestLowMotionSeconds>=2);
});
test('sub-second movie is outside the QA contract',()=>{
 assert.throws(()=>inspectTemporalMotion(clip('short','testsrc2=s=320x180:r=12',0.5)),/MEDIA_CONTRACT_DENIED/);
});
test('empty file and directory are denied before decode',()=>{
 const path=join(root,'empty.mp4');writeFileSync(path,'');
 assert.throws(()=>inspectTemporalMotion(path),/MEDIA_TYPE_OR_SIZE_DENIED/);
 assert.throws(()=>inspectTemporalMotion(root),/MEDIA_TYPE_OR_SIZE_DENIED/);
});
