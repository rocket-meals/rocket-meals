// The paddle enters edge first. Two pockets close behind the shoulders,
// a slower, submerged eddy trails the loaded blade and a thin sheet tears
// into rivulets on recovery. Keep these dry and mono: the game supplies
// the blade's actual bearing, the waterline filter and the valley returns.
const tau = 2 * Math.PI

// A short-lived air cavity excited by pinch-off. Radius in millimetres.
// The frequency starts near the Minnaert resonance and rises a little as
// the neck closes. Small bubbles get only a few audible cycles. Variation
// within each group prevents a series of identical pitched drops.
function bubble(samples, rate, when, radius, amount, random) {
  const start = Math.floor(when * rate)
  const freq = Math.min(rate * .35, 3260 / radius)
  const life = Math.min(3.25 / freq, (.00065 + .00048 * random()) * Math.sqrt(radius))
  const end = Math.min(samples.length, start + Math.ceil(life * 5 * rate))
  const damping = Math.exp(-1 / (life * rate))
  const drift = .031 + .084 * random()
  const step = tau * freq / rate
  let ring = 1, phase = 0, attack = 0
  const edge = 1 - Math.exp(-1 / (rate * .00023))
  for (let i = start; i < end; i++) {
    phase += step * (1 + drift * (1 - ring))
    samples[i] += amount * Math.sin(phase) * ring * attack
    attack += (1 - attack) * edge
    ring *= damping
  }
}

// Dispersed bubbles within one burst of entrained air. The larger pockets
// tend to form first and radiate a lower, less splashy sound.
function cluster(samples, rate, random, when, span, size, strength, count) {
  for (let j = 0; j < count; j++) {
    const t = random() ** 1.36
    const radius = size * (.81 - .28 * t) * Math.exp(2.42 * random())
    const amplitude = strength * (1 - .6 * t) * (.24 + .76 * random() ** 2)
    bubble(samples, rate, when + t * span, radius, amplitude, random)
  }
}

// Irregular impacts along the length of the blade. A lobe has finite
// support and an independent rise and fall. Accumulate the band weights
// first, so overlapping sheets still need only one set of filters.
function lobe(bands, rate, start, rise, tail, bass, middle, treble) {
  const a = Math.round(start * rate)
  const b = a + Math.round(rise * rate)
  const c = b + Math.round(tail * rate)
  const stop = Math.min(c, bands[0].length)
  for (let i = a; i < stop; i++) {
    const x = i < b ? (i - a) / (b - a) : (c - i) / (c - b)
    const envelope = x * x * (3 - 2 * x)
    bands[0][i] += bass * envelope
    bands[1][i] += middle * envelope
    bands[2][i] += treble * envelope
  }
}

function turbulentWater(samples, bands, rate, random) {
  const k = hz => 1 - Math.exp(-tau * hz / rate)
  const sub = k(51), low = k(330), wet = k(1290), air = k(6100)
  const grain = k(27)
  let pressure = 0, sheet = 0, droplets = 0, a = 0, b = 0, c = 0, d = 0, rough = 0
  for (let i = 0; i < samples.length; i++) {
    const noise = random() * 2 - 1
    a += (noise - a) * sub
    b += (noise - b) * low
    c += (noise - c) * wet
    d += (noise - d) * air
    rough += (random() * 2 - 1 - rough) * grain
    const energy = 1 + Math.min(.77, Math.max(-.72, 8 * rough))
    pressure += (b - a - pressure) * low
    sheet += (c - b - sheet) * wet
    droplets += (d - c - droplets) * air
    samples[i] += energy * (.49 * pressure * bands[0][i] +
      .38 * sheet * bands[1][i] + .44 * droplets * bands[2][i])
  }
}

function stroke(ac, random, part) {
  const rate = Math.min(ac.sampleRate, 32000)
  const duration = part === 'catch' ? .255 + .071 * random() :
    part === 'pull' ? .324 + .062 * random() : .452 + .108 * random()
  const out = ac.createBuffer(1, Math.ceil(rate * duration), rate)
  const samples = out.getChannelData(0)
  const bands = Array.from({length: 3}, () => new Float32Array(samples.length))
  const add = (...args) => lobe(bands, rate, ...args)
  const air = (...args) => cluster(samples, rate, random, ...args)
  const depth = .81 + .42 * random()
  if (part === 'catch') {
    const edge = .012 + .019 * random()
    const load = .74 + .43 * random()
    add(0, edge, .099, .52, .48, .151)
    add(edge, .035 * load, .169, .72 * depth, .44 * load, .095)
    add(.041, .073 * load, .130, .34, .285, .056)
    air(.008, .114 * depth, .82, .192, 71)
    air(edge + .028 * load, .141, 1.27 * depth, .217, 103)
    air(.109 + random() * .043, .131, 1.18 * depth, .154, 68)
  } else if (part === 'pull') {
    // Pressure on the blade builds slowly. Stagger the vortices shed by
    // each side, leaving little treble once the paddle is fully engaged.
    add(0, .115, duration - .115, 1.22, .47, .061)
    for (let i = 0; i < 5; i++) {
      const t = .007 + (.64 * i + random() * .43) * duration / 4
      add(t, .016 + random() * .025, .082, .36 + random() * .38, .194, .016)
      air(t + .006, .077, 1.32 * depth, .102 + random() * .072, 26)
    }
  } else {
    // A draining sheet gives way to irregular bundles of drops. Each
    // bundle contains a little spray and several differently sized beads.
    add(0, .045, .214, .44, .54, .146)
    air(.013, .142, .83, .219, 97)
    const spread = .033 + .070 * random()
    add(spread, .041, .151, .32, .23, .097)
    air(spread, .165, 1.28, .195, 53)
    for (let i = 0; i < 12; i++) {
      const f = (i + random()) / 12
      const t = .104 + (duration - .139) * f
      const volume = (.38 + .62 * random()) * (1 - .61 * f)
      add(t, .002, .014 + .018 * random(), .257 * volume, .192 * volume, .103 * volume)
      air(t, .028, .82 + .54 * random(), .149 * volume, 10)
    }
  }
  turbulentWater(samples, bands, rate, random)
  // A smooth gate keeps both ends at zero, including when a trail is
  // resampled at a higher rate. Remove pressure offsets before scaling.
  const dc = 1 - Math.exp(-tau * (part === 'pull' ? 83 : 125) / rate)
  let mean = 0, peak = 1e-8, bed = 0, wash = 0
  const high = 1 - Math.exp(-tau * (part === 'pull' ? 2150 : 6350) / rate)
  for (let i = 0; i < samples.length; i++) {
    bed += (samples[i] - bed) * high
    wash += (bed - wash) * high
    mean += (wash - mean) * dc
    const x = Math.min(1, i / (.0016 * rate), (samples.length - 1 - i) / (.016 * rate))
    samples[i] = (wash - mean) * x * x * (3 - 2 * x)
    peak = Math.max(peak, Math.abs(samples[i]))
  }
  const scale = .75 / peak
  for (let i = 0; i < samples.length; i++) samples[i] *= scale
  return out
}

export function makePaddleBank(ac, random = Math.random) {
  const variants = part => Array.from({length: 6}, () => stroke(ac, random, part))
  return {catch: variants('catch'), pull: variants('pull'), release: variants('release')}
}
