import { spawnSync } from 'node:child_process';
import { lstatSync, openSync, fstatSync, closeSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { readSync } from 'node:fs';

const WIDTH = 64, HEIGHT = 36, FRAME = WIDTH * HEIGHT, FPS = 4;
const MAX_SECONDS = 60, MAX_BYTES = 64 * 1024 * 1024;
function run(program, args, fd, maxBuffer) {
  const r = spawnSync(program, ['-v', 'error', ...args], {
    stdio: [fd, 'pipe', 'pipe'], timeout: 30000, maxBuffer,
    env: { PATH: process.env.PATH || '/usr/bin:/bin', LC_ALL: 'C' }
  });
  if (r.error || r.status !== 0 || r.signal) throw Error('MEDIA_DECODE_DENIED');
  return r.stdout;
}
function digest(fd, size) {
  const hash = createHash('sha256'), buf = Buffer.alloc(65536);
  for (let offset = 0; offset < size;) {
    const n = readSync(fd, buf, 0, Math.min(buf.length, size - offset), offset);
    if (!n) throw Error('MEDIA_CHANGED');
    hash.update(buf.subarray(0,n)); offset += n;
  }
  return hash.digest('hex');
}
/** Local Linux lab. Temporal screening only; not model, identity or release evidence. */
export function inspectTemporalMotion(path) {
  if (process.platform !== 'linux' || !constants.O_NOFOLLOW) throw Error('UNSUPPORTED_RUNTIME');
  const pre = lstatSync(path);
  if (!pre.isFile() || pre.size < 1 || pre.size > MAX_BYTES) throw Error('MEDIA_TYPE_OR_SIZE_DENIED');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.ino !== pre.ino || before.dev !== pre.dev || before.size !== pre.size) throw Error('MEDIA_CHANGED');
    const sha256 = digest(fd,before.size);
    // Force the MOV/MP4 demuxer; disable external data references and network protocols.
    const input = ['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-i','/proc/self/fd/0'];
    const info = JSON.parse(run('ffprobe',[...input,'-show_entries','format=duration:stream=codec_type,width,height','-of','json'],fd,65536));
    const seconds = Number(info.format?.duration);
    const video = info.streams?.filter(s=>s.codec_type==='video') || [];
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > MAX_SECONDS || video.length !== 1 || !Number.isInteger(video[0].width) || !Number.isInteger(video[0].height) || video[0].width < 1 || video[0].height < 1 || video[0].width * video[0].height > 3840*2160) throw Error('MEDIA_CONTRACT_DENIED');
    const raw = run('ffmpeg',[...input,'-map','0:v:0','-an','-sn','-dn','-threads','1','-filter_threads','1','-vf',`fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`,'-frames:v',String(MAX_SECONDS*FPS+1),'-f','rawvideo','pipe:1'],fd,FRAME*(MAX_SECONDS*FPS+2));
    const count = raw.length / FRAME;
    if (!Number.isInteger(count) || count < FPS || Math.abs(count - seconds*FPS)>2) throw Error('FRAME_COVERAGE_DENIED');
    let active=0, longest=0, current=0;
    for(let i=1;i<count;i++) {
      let sum=0;
      for(let j=0;j<FRAME;j++) sum+=Math.abs(raw[i*FRAME+j]-raw[(i-1)*FRAME+j]);
      if(sum/FRAME>=2){active++;current=0;} else {current++;longest=Math.max(longest,current);}
    }
    const after=fstatSync(fd);
    if(after.size!==before.size || after.mtimeMs!==before.mtimeMs || after.ctimeMs!==before.ctimeMs || digest(fd,before.size)!==sha256) throw Error('MEDIA_CHANGED');
    const activeRatio=active/(count-1);
    return Object.freeze({sha256, sampledFrames:count, sampleFps:FPS, activeRatio, longestLowMotionSeconds:longest/FPS, motionScreenPassed:activeRatio>=0.25 && longest/FPS<2, actualModelInferenceVerified:false, characterIdentityVerified:false, publishAuthorized:false});
  } finally { closeSync(fd); }
}
