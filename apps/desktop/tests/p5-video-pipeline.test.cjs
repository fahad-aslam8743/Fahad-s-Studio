const test = require('node:test');
const assert = require('node:assert/strict');
const {
  timelineSchema,
  compileTimelineArgs,
  calculateActiveSegments,
  selectBestTakes,
  detectHardwareEncoders,
  VideoProjectManager,
  FFMPEG_HONEST_LIMITATIONS,
  ASPECT_RESOLUTIONS
} = require('../dist/video-engine.js');

test('timelineSchema validates complete timeline model and enforces strict bounds', () => {
  const valid = timelineSchema.parse({
    id: 'tl_123',
    name: 'Tech Reel',
    aspectRatio: '9:16',
    resolution: {width: 1080, height: 1920},
    fps: 30,
    clips: [
      {
        id: 'clip_1',
        source: 'C:/media/intro.mp4',
        inPoint: 0.5,
        outPoint: 4.5,
        speed: 1.0,
        volume: 1.0,
        filter: 'cinematic',
        transition: 'fade',
        transitionDuration: 0.5
      }
    ],
    audioTracks: [
      {
        id: 'aud_1',
        source: 'C:/media/music.mp3',
        type: 'music',
        volume: 0.25,
        ducking: true,
        offset: 0
      }
    ],
    textOverlays: [
      {
        id: 'txt_1',
        text: 'Autonomous Drone Flight',
        type: 'lower_third',
        startTime: 0.5,
        endTime: 4.0,
        fontSize: 44,
        color: 'white',
        boxColor: 'black@0.6',
        position: 'lower_third'
      }
    ],
    loudnorm: true,
    exportPreset: 'reels',
    output: 'C:/media/final_reels.mp4'
  });

  assert.equal(valid.name, 'Tech Reel');
  assert.equal(valid.aspectRatio, '9:16');
  assert.equal(valid.clips.length, 1);
  assert.equal(valid.audioTracks[0].ducking, true);
  assert.equal(valid.textOverlays[0].position, 'lower_third');

  // Rejects invalid aspect ratio
  assert.throws(() => {
    timelineSchema.parse({
      ...valid,
      aspectRatio: '21:9'
    });
  }, /Invalid/);

  // Rejects clip speed out of bounds
  assert.throws(() => {
    timelineSchema.parse({
      ...valid,
      clips: [{...valid.clips[0], speed: 10}]
    });
  });

  // Rejects empty clips
  assert.throws(() => {
    timelineSchema.parse({
      ...valid,
      clips: []
    });
  });
});

test('compileTimelineArgs generates fast proxy preview arguments vs full-res arguments', () => {
  const sampleTimeline = timelineSchema.parse({
    id: 'sample_tl',
    name: 'Sample',
    aspectRatio: '16:9',
    resolution: {width: 1920, height: 1080},
    fps: 30,
    clips: [
      {
        id: 'c1',
        source: 'C:/video1.mp4',
        inPoint: 1.0,
        outPoint: 5.0,
        speed: 1.0,
        volume: 1.0,
        filter: 'cinematic',
        transition: 'none',
        transitionDuration: 0.5
      }
    ],
    audioTracks: [
      {
        id: 'm1',
        source: 'C:/music.mp3',
        type: 'music',
        volume: 0.2,
        ducking: true,
        offset: 0
      }
    ],
    textOverlays: [
      {
        id: 't1',
        text: 'Opening Scene',
        type: 'lower_third',
        startTime: 0.5,
        endTime: 3.5,
        fontSize: 42,
        color: 'white',
        boxColor: 'black@0.6',
        position: 'lower_third'
      }
    ],
    loudnorm: true,
    exportPreset: 'youtube',
    output: 'C:/output.mp4'
  });

  // Preview Mode
  const previewArgs = compileTimelineArgs(sampleTimeline, true);
  assert.ok(previewArgs.includes('ultrafast'), 'Preview must use ultrafast preset');
  assert.ok(previewArgs.includes('28'), 'Preview must use higher CRF for rapid proxy render');
  const previewFilter = previewArgs[previewArgs.indexOf('-filter_complex') + 1];
  assert.ok(previewFilter.includes('scale=960:540'), 'Preview must scale to proxy resolution (540p)');

  // Final Render Mode
  const finalArgs = compileTimelineArgs(sampleTimeline, false);
  assert.ok(finalArgs.includes('medium'), 'Final render must use medium quality preset');
  assert.ok(finalArgs.includes('20'), 'Final render must use CRF 20 for high fidelity');
  const finalFilter = finalArgs[finalArgs.indexOf('-filter_complex') + 1];
  assert.ok(finalFilter.includes('scale=1920:1080'), 'Final render must scale to 1080p');
  assert.ok(finalFilter.includes('sidechaincompress'), 'Must include sidechain ducking filter');
  assert.ok(finalFilter.includes('loudnorm='), 'Must include EBU R128 loudnorm filter');
  assert.ok(finalFilter.includes('drawtext='), 'Must include drawtext title overlay filter');
});

test('calculateActiveSegments inverts silence intervals into active speech segments', () => {
  const silences = [
    {start: 2.0, end: 4.0, duration: 2.0},
    {start: 8.0, end: 11.0, duration: 3.0}
  ];
  const active = calculateActiveSegments(15.0, silences, 0.1);
  assert.equal(active.length, 3);
  assert.equal(active[0].start, 0);
  assert.ok(active[0].end <= 2.1);
  assert.ok(active[1].start >= 3.9);
  assert.ok(active[2].end === 15.0);

  // If no silence detected, returns full span
  const full = calculateActiveSegments(20.0, []);
  assert.deepEqual(full, [{start: 0, end: 20.0}]);
});

test('selectBestTakes eliminates false starts and ranks segments by duration & energy', () => {
  const segments = [
    {start: 0.0, end: 0.8, energy: 0.9}, // False start < 1.2s -> should be discarded
    {start: 1.0, end: 6.0, energy: 0.8}, // 5s segment, optimal duration
    {start: 7.0, end: 15.0, energy: 0.95}, // 8s segment, high energy
    {start: 16.0, end: 35.0, energy: 0.4} // 19s rambling segment
  ];

  const best = selectBestTakes(segments, 15);
  assert.ok(!best.some(s => (s.end - s.start) < 1.0), 'Must not include false starts under 1.0s');
  assert.ok(best.length >= 2, 'Should pick best segments fitting target duration');
  // Order must remain chronologically sorted
  for (let i = 1; i < best.length; i++) {
    assert.ok(best[i].start >= best[i - 1].end);
  }
});

test('detectHardwareEncoders returns structured detection status', async () => {
  const hw = await detectHardwareEncoders();
  assert.equal(typeof hw.nvenc, 'boolean');
  assert.equal(typeof hw.qsv, 'boolean');
  assert.equal(typeof hw.amf, 'boolean');
  assert.ok(['h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264'].includes(hw.selectedEncoder));
  assert.ok(Array.isArray(hw.encoderArgs));
});

test('VideoProjectManager manages named projects, version histories, undo, and incremental edits', () => {
  const pm = new VideoProjectManager();
  const initialTimeline = timelineSchema.parse({
    id: 'proj_tl_1',
    name: 'Product Launch',
    aspectRatio: '16:9',
    resolution: {width: 1920, height: 1080},
    fps: 30,
    clips: [
      {
        id: 'c1',
        source: 'C:/media/demo.mp4',
        inPoint: 2.0,
        outPoint: 10.0,
        speed: 1.0,
        volume: 1.0,
        filter: 'none',
        transition: 'none',
        transitionDuration: 0.5
      }
    ],
    audioTracks: [],
    textOverlays: [],
    loudnorm: true,
    exportPreset: 'youtube',
    output: 'C:/media/launch.mp4'
  });

  // 1. Create Project
  const proj = pm.createProject('Product Launch', initialTimeline);
  assert.equal(proj.name, 'Product Launch');
  assert.equal(proj.currentVersion, 1);
  assert.equal(proj.history.length, 1);

  // 2. Make Shorter (-25%)
  const shorter = pm.makeShorter(proj.id, 0.25);
  assert.equal(shorter.currentVersion, 2);
  const shorterClip = shorter.history[1].timeline.clips[0];
  assert.ok(shorterClip.outPoint < 10.0, 'Clip duration should be reduced');

  // 3. Make Punchier (1.25x tempo)
  const punchier = pm.makePunchier(proj.id);
  assert.equal(punchier.currentVersion, 3);
  const punchierClip = punchier.history[2].timeline.clips[0];
  assert.equal(punchierClip.speed, 1.25, 'Speed should be ramped to 1.25x');
  assert.equal(punchierClip.transition, 'fade');

  // 4. Switch Aspect to 9:16 Vertical
  const vertical = pm.switchAspect(proj.id, '9:16');
  assert.equal(vertical.currentVersion, 4);
  assert.equal(vertical.history[3].timeline.aspectRatio, '9:16');
  assert.equal(vertical.history[3].timeline.resolution.width, 1080);
  assert.equal(vertical.history[3].timeline.resolution.height, 1920);

  // 5. Undo step
  const undone = pm.undo(proj.id);
  assert.ok(undone);
  assert.equal(undone.currentVersion, 3);
  assert.equal(undone.history.length, 3);
});


test('timeline compiler applies clip speed and volume, mixes every audio track, and creates real transitions', () => {
  const timeline = timelineSchema.parse({
    id: 'compiler-test', name: 'Compiler Test', aspectRatio: '16:9', resolution: {width: 1280, height: 720}, fps: 30,
    clips: [
      {id: 'c1', source: 'C:/media/a.mp4', inPoint: 0, outPoint: 8, speed: 1.25, volume: 0.8, filter: 'cinematic', transition: 'none', transitionDuration: 0.5},
      {id: 'c2', source: 'C:/media/b.mp4', inPoint: 1, outPoint: 7, speed: 1, volume: 0.7, filter: 'warm', transition: 'wipe', transitionDuration: 0.6}
    ],
    audioTracks: [
      {id: 'voice', source: 'C:/media/voice.wav', type: 'voice', volume: 1, ducking: false, offset: 0.2},
      {id: 'music', source: 'C:/media/music.mp3', type: 'music', volume: 0.22, ducking: true, offset: 0}
    ],
    textOverlays: [{id: 'title', text: "It's a JARVIS cut, 100%", type: 'title', startTime: 0, endTime: 3, fontSize: 42, color: 'white', boxColor: 'black@0.6', position: 'center'}],
    loudnorm: true, exportPreset: 'youtube', output: 'C:/media/out.mp4'
  });
  const args = compileTimelineArgs(timeline, false, 'libx264').join(' ');
  assert.match(args, /setpts=PTS\/1\.25/);
  assert.match(args, /volume=0\.8/);
  assert.match(args, /volume=0\.7/);
  assert.match(args, /xfade=transition=wipeleft/);
  assert.match(args, /acrossfade/);
  assert.match(args, /sidechaincompress/);
  assert.match(args, /a_track_0/);
  assert.match(args, /a_track_1/);
  assert.match(args, /drawtext=/);
});

test('timeline schema rejects invalid clip ranges, duplicate clip IDs and invalid overlay colors', () => {
  const base = {
    id: 'bad', name: 'Bad', aspectRatio: '16:9', resolution: {width: 1280, height: 720}, fps: 30,
    clips: [
      {id: 'same', source: 'C:/a.mp4', inPoint: 4, outPoint: 3},
      {id: 'same', source: 'C:/b.mp4', inPoint: 0, outPoint: 3}
    ], audioTracks: [],
    textOverlays: [{id: 't', text: 'x', type: 'title', startTime: 2, endTime: 1, color: 'white;movie=bad', boxColor: 'black@0.6'}],
    output: 'C:/out.mp4'
  };
  assert.throws(() => timelineSchema.parse(base));
});

test('FFMPEG_HONEST_LIMITATIONS clearly documents what FFmpeg can and cannot do', () => {
  assert.ok(Array.isArray(FFMPEG_HONEST_LIMITATIONS.whatFfmpegCanDo));
  assert.ok(Array.isArray(FFMPEG_HONEST_LIMITATIONS.whatFfmpegCannotDo));
  assert.ok(typeof FFMPEG_HONEST_LIMITATIONS.plainWordsSummary === 'string');

  // Verifies explicit statements on generative video and AI B-roll
  const cannotText = FFMPEG_HONEST_LIMITATIONS.whatFfmpegCannotDo.join(' ');
  assert.ok(cannotText.includes('CANNOT generate novel imagery or synthesize video from text prompts'));
  assert.ok(cannotText.includes('CANNOT create semantic AI B-roll out of thin air'));
});
