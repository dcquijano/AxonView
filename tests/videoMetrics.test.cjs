const test = require('node:test');
const assert = require('node:assert/strict');
const { nextVideoBitrate, videoStats, connectionQuality } = require('../src/lib/videoMetrics.js');

test('viewer loss uses interval packets and never mixes sources or reports idle time as perfect', () => {
  const video = { id: 'v', kind: 'video', type: 'inbound-rtp', timestamp: 100,
    packetsReceived: 800, packetsLost: 100, jitter: 0.0116 };
  const sample = previous => videoStats(new Map([['v', video]]), 'inbound', previous);
  const first = sample();
  assert.equal(first.loss, null);
  assert.equal(first.jitterMs, 12);
  Object.assign(video, { timestamp: 2100, packetsReceived: 897, packetsLost: 103 });
  const next = sample(first);
  assert.equal(next.loss, 0.03);
  video.timestamp += 2000;
  assert.equal(sample(next).loss, null);
  video.packetsReceived++;
  video.packetsLost--;
  assert.equal(sample(next).loss, null);
  video.packetsLost++;
  assert.equal(sample(next).loss, 0);
  video.id = 'new-stream';
  assert.equal(sample(next).loss, null);
});

test('viewer reports only the selected route type and handles partial quality data', () => {
  const report = new Map([
    ['v', { type: 'inbound-rtp', kind: 'video', transportId: 't' }],
    ['t', { selectedCandidatePairId: 'pair' }],
    ['pair', { localCandidateId: 'local', remoteCandidateId: 'remote' }],
    ['local', { candidateType: 'host' }],
  ]);
  assert.equal(videoStats(report, 'inbound').route, null);
  report.set('remote', { candidateType: 'srflx' });
  assert.equal(videoStats(report, 'inbound').route, 'Direct');
  report.get('remote').candidateType = 'relay';
  assert.equal(videoStats(report, 'inbound').route, 'Relay');
  assert.equal(connectionQuality({ rttMs: 45, loss: null }), 'Limited data');
  assert.equal(connectionQuality({ rttMs: 45, loss: 0 }), 'Good');
  assert.equal(connectionQuality({ rttMs: 150, loss: 0 }), 'Fair');
  assert.equal(connectionQuality({ jitterMs: 80 }), 'Poor');
  assert.equal(connectionQuality({ rttMs: 45, loss: 0.05 }), 'Poor');
});

test('viewer rates use matching video samples and the selected network route', () => {
  const report = new Map([
    ['audio', { type: 'inbound-rtp', kind: 'audio', bytesReceived: 5000 }],
    ['old', { type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.8 }],
    ['transport', { selectedCandidatePairId: 'active' }],
    ['active', { type: 'candidate-pair', currentRoundTripTime: 0.053 }],
    ['video', { id: 'screen', type: 'inbound-rtp', kind: 'video', transportId: 'transport',
      timestamp: 100, bytesReceived: 500, framesDecoded: 50 }],
  ]);
  const first = videoStats(report, 'inbound');
  assert.equal(first.bitrate, null);
  assert.equal(first.rttMs, 53);
  const stream = report.get('video');
  Object.assign(stream, { timestamp: 2100, bytesReceived: 500500, framesDecoded: 98 });
  const second = videoStats(report, 'inbound', first);
  assert.equal(second.bitrate, 2000000);
  assert.equal(second.fps, 24);
  stream.id = 'different screen';
  assert.equal(videoStats(report, 'inbound', first).bitrate, null);
  assert.equal(videoStats(report, 'outbound'), null);
});

test('host uses remote loss and available capacity, then recovers gradually', () => {
  const report = new Map([
    ['video', { id: 'screen', type: 'outbound-rtp', mediaType: 'video', remoteId: 'receiver' }],
    ['receiver', { fractionLost: 0.09, roundTripTime: 0.16 }],
    ['route', { type: 'candidate-pair', nominated: true, state: 'succeeded', availableOutgoingBitrate: 2000000 }],
  ]);
  const stats = videoStats(report, 'outbound');
  assert.equal(stats.loss, 0.09);
  assert.equal(stats.rttMs, 160);
  assert.equal(nextVideoBitrate(4000000, stats), 1700000);
  assert.equal(nextVideoBitrate(1200000, stats), 900000);
  assert.equal(nextVideoBitrate(900000, { ...stats, loss: 0 }), 1150000);
  assert.equal(nextVideoBitrate(4000000, { rttMs: 500 }), 1800000);
  assert.equal(nextVideoBitrate(350000, { loss: 0.1 }), 350000);
  assert.equal(nextVideoBitrate(6000000, { loss: 0 }), 6000000);
  assert.equal(nextVideoBitrate(2500000, {}), 2500000);
});
