import {createLakeAudio} from './lake-audio.js'
import {createVortexAudio} from './vortex-audio.js'
import {vortexState} from './vortex-flow.js'
import { ZMIN, ZMAX, LIP, width, center, level, clamp, smooth, noise, rand, rocks } from './world.js'
import { fallImpacts } from './landings.js'
import { poolGrid } from './plunge.js'
import { poolWeight } from './pool-reach.js'

const TAU = 2 * Math.PI, immersedCutoff = 3200

// The procedural sound field shares a bus with the local CC0 lake and paddle recordings.
// Sustained layers use unit RMS. One-shot impacts are peak normalized.
function makeBuffer(ac, seconds, fill, rate = ac.sampleRate, transient = false) {
  const buffer = ac.createBuffer(1, Math.round(rate * seconds), rate)
  const a = buffer.getChannelData(0)
  fill(a, rate)
  let power = 0, peak = 0
  for (let i = 0; i < a.length; i++) {
    power += a[i] * a[i]
    peak = Math.max(peak, Math.abs(a[i]))
  }
  const gain = transient ? 1 / Math.max(.0001, peak) : Math.sqrt(a.length / Math.max(power, 1e-6))
  for (let i = 0; i < a.length; i++) a[i] *= gain
  return buffer
}

// A finite packet of damped pressure oscillations. Recurrence avoids
// evaluating trig functions for every sample during the initial bake.
function ring(a, rate, start, hz, seconds, amplitude, loop = false) {
  const omega = TAU * hz / rate, damping = Math.exp(-1 / (seconds * rate))
  const pole = 2 * Math.cos(omega)
  let prev = -Math.sin(omega), current = 0
  const n = Math.min(Math.ceil(5 * seconds * rate), loop ? a.length : a.length - start)
  for (let i = 0; i < n; i++) {
    const j = start + i
    a[j >= a.length ? j - a.length : j] += amplitude * current
    const next = pole * current - prev
    prev = current
    current = next
    amplitude *= damping
  }
}

// Two crank turns per cycle, eight firings with the uneven spacing heard
// at one bank of a cross-plane V8. Excite the exhaust, manifold and hull
// separately. Timing and pressure scatter keep the idle from sounding tonal.
const REFERENCE_RPM = 1920
function motor(ac, random) {
  const rate = Math.min(32000, ac.sampleRate)
  const cylinders = [.96, .43, .46, 1, .41, .83, .97, .37]
  const cycles = 40, seconds = 120 * cycles / REFERENCE_RPM
  const impulses = []
  for (let n = 0; n < cycles * 8; n++) {
    const t = n * seconds / (8 * cycles) + random() * .00043
    const strength = cylinders[n % 8] * (.72 + .56 * random())
    impulses.push([Math.floor(t * rate), strength])
  }
  const exhaust = makeBuffer(ac, seconds, a => {
    const air = rand(19399), length = Math.round(rate * .022)
    for (const [i, power] of impulses) {
      ring(a, rate, i, 87 + random() * 13, .013, power * .78, true)
      ring(a, rate, i, 158 + random() * 12, .0086, power * .55, true)
      ring(a, rate, i, 349 + random() * 45, .0038, power * .23, true)
      const echo = (i + Math.floor(rate * .0057)) % a.length
      ring(a, rate, echo, 113, .009, -power * .47, true)
      // Pulsed turbulent gas flow through the pipe fills in the spaces
      // between the exact harmonics of the firing sequence.
      let hiss = 0, low = 0
      for (let j = 0; j < length; j++) {
        hiss += (air() * 2 - 1 - hiss) * .12
        low += (hiss - low) * .015
        const envelope = Math.min(1, j * 800 / rate) * (1 - j / length)
        a[(i + j) % a.length] += 2 * power * envelope * (hiss - low)
      }
    }
  }, rate)
  const induction = makeBuffer(ac, seconds, a => {
    for (const [i, power] of impulses) {
      const delay = Math.floor(rate * (.001 + random() * .0008))
      let pressure = 0, slow = 0
      for (let j = 0; j < rate * .011; j++) {
        const t = j / (rate * .011)
        pressure += (random() * 2 - 1 - pressure) * .35
        slow += (pressure - slow) * .043
        a[(i + j + delay) % a.length] += power * (pressure - slow) * (1 - t) ** 3
      }
      ring(a, rate, i, 711 + 120 * random(), .0029, power * .047, true)
    }
  }, rate)
  // The pressure pulses start with a positive half-cycle. Subtract the
  // mean after normalization to leave every changing component at its
  // original level when the loop speeds up or slows down.
  for (const buffer of [exhaust, induction]) {
    const a = buffer.getChannelData(0)
    let mean = 0
    for (let i = 0; i < a.length; i++) mean += a[i]
    mean /= a.length
    for (let i = 0; i < a.length; i++) a[i] -= mean
  }
  return { exhaust, induction }
}

// An impact first displaces the surface with a soft thud. A spray of
// bubbles and smaller delayed impacts follows it back into the water.
function impact(ac, random, kind) {
  const fine = kind === 'drops', slow = kind === 'lap'
  const seconds = fine ? .41 : slow ? .79 : .48
  return makeBuffer(ac, seconds, (a, rate) => {
    if (!fine) {
      let hiss = 0, low = 0
      const attack = slow ? .081 : .008
      for (let i = 0; i < a.length; i++) {
        const t = i / rate
        const shape = Math.min(1, t / attack) * (1 - t / seconds) ** 4
        hiss += (random() * 2 - 1 - hiss) * (slow ? .29 : .48)
        low += (hiss - low) * .04
        a[i] = shape * (.88 * hiss + 2.7 * low)
      }
      ring(a, rate, Math.floor(rate * attack), 132 + 101 * random(), .018, .27)
    }
    const count = fine ? 11 : slow ? 74 : 52
    for (let i = 0; i < count; i++) {
      const t = random() ** 2
      const start = Math.floor(t * rate * seconds * .76)
      const pitch = (fine ? 970 : 370) * 4.7 ** random()
      const strength = (.16 + .62 * random()) * (1 - .67 * t)
      ring(a, rate, start, pitch, .0012 + random() * .0034, strength * (fine ? .88 : .6))
    }
    // Taper both ends to prevent clicks at steep playback rates.
    for (let i = 0; i < .003 * rate; i++) {
      a[i] *= i / (.003 * rate)
      a[a.length - 1 - i] *= i / (.003 * rate)
    }
  }, Math.min(ac.sampleRate, 24000), true)
}

function rain(ac, random) {
  // Small bright water impacts interspersed with duller taps on foliage.
  return makeBuffer(ac, 5.71, (a, rate) => {
    for (let n = 0; n < 4180; n++) {
      const i = Math.floor(random() * a.length)
      const f = 850 + 3900 * random()
      const gain = .12 + random() ** 4
      const length = Math.ceil(rate * (.0013 + random() * .007))
      let y = 0
      for (let j = 0; j < length; j++) {
        y += (random() * 2 - 1 - y) * .62
        a[(i + j) % a.length] += gain * y * (1 - j / length) ** 2
      }
      if (n % 3 === 0) ring(a, rate, i, f, .0024, gain * .29, true)
    }
  }, Math.min(ac.sampleRate, 24000))
}

// Difference of low-pass filters, from sub-bass in the plunge basin to the broad hiss
// at a breaker. Run in once over the end of the buffer to close the loop seamlessly.
function band(ac, random, lo, hi, feedback = 0) {
  return makeBuffer(ac, 4.15, (a, rate) => {
    const k1 = 1 - Math.exp(-TAU * lo / rate), k2 = 1 - Math.exp(-TAU * hi / rate)
    let b = 0, c = 0
    for (let i = 0; i < a.length; i++) a[i] = random() * 2 - 1
    for (let i = -Math.floor(rate * .07); i < a.length; i++) {
      // Modest positive feedback rounds out the broad resonance of
      // aerated water without turning up the octave above it.
      const v = a[i < 0 ? i + a.length : i] + feedback * (c - b)
      b += (v - b) * k1
      c += (v - c) * k2
      if (i >= 0) a[i] = c - b
    }
  }, Math.min(ac.sampleRate, 24000))
}

// Populations of resonating, entrained air bubbles. Minnaert's approximation at
// one atmosphere is about 3.26 kHz for a 1 mm bubble. Smaller bubbles damp faster.
function bubbles(ac, random) {
  return makeBuffer(ac, 5.21, (a, rate) => {
    // Short individual resonances ride on a lower collective pressure
    // pulse. Keep the energy of pocket closures in bins of eight samples.
    const cloud = new Float32Array(Math.ceil(a.length / 8))
    for (let j = 0; j < 820; j++) {
      const t0 = Math.floor(random() * a.length)
      const radiusMM = .65 * Math.pow(15, random())
      const decay = (.00065 + .00084 * random()) * Math.sqrt(radiusMM)
      const power = random() ** 2.5
      ring(a, rate, t0, 3260 / radiusMM, decay, .36 * power, true)
      cloud[t0 >> 3] += power * radiusMM
    }
    // A short broadband pressure burst for the whole cloud. Advance once
    // through the tail before time zero to close the loop at both filters.
    const warm = Math.round(rate * .21)
    const decay = Math.exp(-1 / (rate * .021))
    const low = 1 - Math.exp(-TAU * 65 / rate), high = 1 - Math.exp(-TAU * 300 / rate)
    let flow = rand(81933), energy = 0, envelope = 0, y = 0, slow = 0, burst = 0
    for (let i = -warm; i < a.length; i++) {
      if (i === a.length - warm) flow = rand(81933)
      const j = i < 0 ? i + a.length : i
      energy *= decay
      if (!(j & 7)) energy += cloud[j >> 3]
      envelope += (energy - envelope) * .019
      y += (flow() * 2 - 1 - y) * high
      slow += (y - slow) * low
      burst += (y - slow - burst) * .092
      if (i >= 0) a[i] += burst * envelope
    }
  }, Math.min(ac.sampleRate, 22050))
}

function sing(ac, random, master) {
  const notes = random() < .5 ? [1, 1.14, 1.07, .94, .96] : [1, .91, 1.17]
  const span = .175 + random() * .075
  const pitch = 1750 + 900 * random()
  const voice = makeBuffer(ac, notes.length * span, (a, rate) => {
    for (let n = 0; n < notes.length; n++) {
      const offset = Math.floor(n * span * rate)
      const duration = rate * span * (.39 + random() * .46)
      let phase = 0
      for (let i = 0; i < duration; i++) {
        const t = i / duration
        const contour = 1 + .16 * Math.sin((t * 1.25 - .4) * Math.PI) - .24 * t
        phase += TAU * pitch * notes[n] * contour / rate
        const envelope = Math.sin(Math.PI * t) ** 2
        a[offset + i] = envelope * (Math.sin(phase) + .08 * Math.sin(2 * phase))
      }
    }
  })
  const player = ac.createBufferSource(), panner = ac.createStereoPanner(), gain = ac.createGain()
  player.buffer = voice
  gain.gain.value = .0009 + random() * .0021
  panner.pan.value = random() * 1.8 - .9
  player.connect(gain).connect(panner).connect(master)
  player.start()
  player.onended = () => { player.disconnect(); gain.disconnect(); panner.disconnect() }
}

export function createAudio(ctx) {
  const { camera, params, sim } = ctx
  let ac, bus, air, immersedSend, master, waterFilter, suspendTimer, enabled = false, below = false
  let last = -1, nextField = 0, nextBird = 0, nextRipple = 0, nextTap = 0
  let nextBow = 0, nextStone = 0, entry = 0, head = NaN
  const plume = {}, previous = { t: -1 }, vortexEye = {}
  let immersed = false, lastSide = 0, bladePan = 0, nextCatch = 0
  const random = rand(496239)
  const field = [], sample = {}
  let lakeVoice, vortex, previousWet = 0
  const splashes = {}, craft = {}
  const weather = []
  const banks = new Map()
  const waterline = z => sim.reservoir ? level(z) + sim.reservoir.offsetAt(z) : sim.surging || sim.flood?.active
    ? level(z)+(sim.stage?.(z) ?? sim.rise?.(z) ?? 0) : level(z)
  const flowAt = (base,z) => Math.sqrt(Math.max(0,base+(sim.extra?.(z)??0)/60))

  function fade(param, target, dt = .13) {
    param.setTargetAtTime(target, ac.currentTime, dt)
  }

  // Keep a few samples of headroom even during a full-speed turn in rain.
  // The capture tool applies another 2.3x gain when it writes 16-bit PCM.
  function output() {
    bus = ac.createGain()
    master = ac.createGain()
    master.gain.value = 0
    const guard = ac.createWaveShaper()
    const curve = new Float32Array(4097)
    for (let i = 0; i < curve.length; i++) {
      const x = (i - 2048) / 2048, over = Math.abs(x) - .26
      curve[i] = over <= 0 ? x : Math.sign(x) * (.26 + .147 * Math.tanh(over / .147))
    }
    guard.curve = curve
    waterFilter=ac.createBiquadFilter()
    waterFilter.type='lowpass'
    waterFilter.frequency.value=21300
    waterFilter.Q.value=-5.7
    // The interface muffles the valley and the engine above the water.
    // Bubbles in the listener's own medium have a second, shorter path.
    // Both paths pass through the same mute and output limiter.
    air = ac.createGain()
    immersedSend = ac.createGain()
    immersedSend.gain.value = 0
    bus.connect(air).connect(waterFilter).connect(master)
    immersedSend.connect(master)
    master.connect(guard).connect(ac.destination)
    // Two soft, dark early reflections off the valley walls. Unequal
    // delays give the engine and individual catches a little open space.
    for (const side of [-1, 1]) {
      const delay = ac.createDelay(.25), rolloff = ac.createBiquadFilter()
      const wet = ac.createGain(), pan = ac.createStereoPanner()
      delay.delayTime.value = side < 0 ? .091 : .163
      rolloff.type = 'lowpass'
      rolloff.frequency.value = side < 0 ? 2050 : 1510
      rolloff.Q.value = -3
      wet.gain.value = side < 0 ? .083 : .057
      pan.pan.value = .66 * side
      bus.connect(delay).connect(rolloff).connect(wet).connect(pan).connect(air)
    }
  }

  function layer(buffer, cutoff, sync = false) {
    return { buffer, cutoff, sync, rate: sync ? 1 : .88 + .22 * random(),
      startOffset: sync ? 0 : random() * buffer.duration, phase: random() * TAU, silent: true }
  }

  // Muted weather and vehicle layers keep their immutable sample data
  // without running a source, a filter and a panner on the audio thread.
  function wake(v) {
    const source = ac.createBufferSource(), gain = ac.createGain()
    const pan = ac.createStereoPanner(), filter = ac.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = -2.8
    filter.frequency.value = v.cutoff
    source.buffer = v.buffer
    source.loop = true
    source.playbackRate.value = v.rate
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(pan).connect(bus)
    if (v.wetSend) pan.connect(immersedSend)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); pan.disconnect() }
    source.start(0, v.startOffset)
    Object.assign(v, { source, gain, filter, pan })
  }

  function mix(v, volume, pan, cutoff = v.cutoff, rate = v.rate, response = .11) {
    const silent = volume < .00001
    if (silent && v.silent) {
      if (v.source && ac.currentTime > v.rest) {
        v.source.stop()
        v.source = v.gain = v.pan = v.filter = null
      }
      return
    }
    if (!v.source) wake(v)
    fade(v.gain.gain, silent ? 0 : volume, response)
    if (silent) {
      v.rest = ac.currentTime + Math.max(1.5, 9 * response)
    } else {
      fade(v.pan.pan, clamp(pan, -.96, .96), Math.min(.075, response))
      if (below && v.wetSend) cutoff = Math.min(immersedCutoff, cutoff)
      fade(v.filter.frequency, clamp(cutoff, 120, ac.sampleRate * .48), response)
      // Let each bed drift independently over successive passes through
      // its buffer. Keep the two motor layers on a single crank clock.
      if (!v.sync) {
        const t = ac.currentTime
        rate *= 1 + .027 * noise(.67 * t, 31 * v.phase) + .014 * noise(1.79 * t, 91 * v.phase)
      }
      fade(v.source.playbackRate, rate, v.silent ? .009 : response)
    }
    v.silent = silent
  }

  function hit(kind, level, pan, rate = 1, delay = 0) {
    if (level < .001) return
    const pool = splashes[kind]
    const source = ac.createBufferSource(), gain = ac.createGain(), panner = ac.createStereoPanner()
    source.buffer = pool[Math.floor(random() * pool.length)]
    source.playbackRate.value = rate * (.86 + .27 * random())
    gain.gain.value = level
    panner.pan.value = clamp(pan, -.96, .96)
    source.connect(gain).connect(panner).connect(bus)
    source.onended = () => { source.disconnect(); gain.disconnect(); panner.disconnect() }
    source.start(ac.currentTime + delay)
  }

  // Match the stone's initial rim and the returning beads. The animated
  // crown and rebound both run on an age scaled by the square root of size.
  function splash(x, z, size = 1) {
    if (!enabled || ac.currentTime < nextStone) return
    const { distance, pan } = locate(x, waterline(z), z)
    const scale = Math.sqrt(size), travel = Math.min(.2, distance / 343)
    const gain = .208 * scale / Math.hypot(1, distance / 8)
    if (!lakeVoice.stone(pan,gain/.197,travel)) {
      hit('splash', .59*gain, pan, .83 / scale, travel)
      hit('drops', .24 * gain, pan, 1.08 / scale, travel + .32 * scale)
    }
    nextStone = ac.currentTime + .088
  }

  function build() {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio) return false
    ac = new Audio()
    output()
    lakeVoice = createLakeAudio(ac,bus)
    const rumble = band(ac, random, 70, 375)
    const rush = band(ac, random, 108, 1140)
    const foam = band(ac, random, 900, 3300, .75)
    const gurgle = bubbles(ac, random)
    const trees = band(ac, random, 270, 750)
    const patter = rain(ac, random)
    const engine = motor(ac, random)
    for (const kind of ['drops', 'lap', 'splash'])
      splashes[kind] = Array.from({ length: 4 }, () => impact(ac, random, kind))

    vortex = createVortexAudio(ac,bus,[rumble,gurgle,rush,foam],splashes.lap)

    // The paired sources give short-wave spray a broad stereo image.
    // Keep the low thump of the basin more correlated between ears.
    function emitter(buffer, type, lateral, offset, volume, cutoff, spread = 0, landing) {
      field.push({ ...layer(buffer, cutoff), type, lateral, offset, volume, landing,
        spread: Math.sign(lateral) * spread, wetSend: buffer === gurgle })
    }
    for (const side of [-1, 1]) {
      // Two halves of the main impact and the two outer spray fans.
      emitter(rumble, 'falls', side * .65, 0, .043, 735, .12, fallImpacts[0])
      emitter(rush, 'falls', side * .92, 0, .039, 2840, .55, fallImpacts[0])
      emitter(foam, 'falls', side * .13, 0, .021, 8350, .89, fallImpacts[side < 0 ? 1 : 4])
      emitter(rush, 'channel', side * .26, side * 4, .023, 830, .15)
      emitter(foam, 'channel', side * .6, side * -2, .014, 8600, .90)
      emitter(gurgle, 'channel', side * .19, side * 1.8, .007, 5300, .81)
      emitter(trees, 'canopy', side, -3, .0085, 2000)
      weather.push({ side, patter: layer(patter, 8800), spray: layer(foam, 6100) })
    }
    craft.exhaust = layer(engine.exhaust, 1150, true)
    craft.intake = layer(engine.induction, 2250, true)
    craft.prop = layer(rush, 2100)
    craft.cavitation = layer(gurgle, 4100)
    craft.cavitation.wetSend = true
    craft.port = layer(foam, 6500)
    craft.starboard = layer(foam, 6500)

    // Only boulders that intersect the wetted channel produce impacts.
    for (const r of rocks) {
      if (Math.abs(r.x - center(r.z)) > width(r.z) + r.rx ||
          Math.abs(r.y - level(r.z)) > r.ry + .21 || r.rx < .15) continue
      const key = Math.floor(r.z / 14)
      if (!banks.has(key)) banks.set(key, [])
      banks.get(key).push(r)
    }
    nextBird = ac.currentTime + 3.4
    return true
  }

  function setEnabled(on) {
    if (on && !ac && !build()) return false
    enabled = !!on
    if (!ac) return false
    clearTimeout(suspendTimer)
    if (!on) {
      lakeVoice.release(0,true)
      vortex.stop()
      immersed = false
      previousWet = nextCatch = 0
    }
    if (on) {
      ac.resume().catch(() => {})
      last = -1
      nextField = entry = 0
      head = NaN
      previous.t = -1
    } else {
      suspendTimer = setTimeout(() => {
        if (!enabled && ac.state === 'running') ac.suspend().catch(() => {})
      }, 600)
    }
    fade(master.gain, on ? .86 : 0, on ? .22 : .055)
    return enabled
  }

  // Project each world position onto the listener's actual right and back
  // vectors. This also works with a rolled camera orbiting a moving hull.
  function locate(x, y, z) {
    const p = camera.position, axes = camera.matrixWorld.elements
    const dx = x - p.x, dy = y - p.y, dz = z - p.z
    const distance = Math.hypot(dx, dy, dz)
    const pan = (dx * axes[0] + dy * axes[1] + dz * axes[2]) / (distance + .35)
    const rear = Math.max(0, (dx * axes[8] + dy * axes[9] + dz * axes[10]) / (distance + 1))
    return { distance, pan, rear }
  }

  function waterAt(x, z) {
    sim.sample(x, z, sample)
    const energy = clamp(.15 + Math.hypot(sample.vx, sample.vz) * .17 +
      (sample.foam || 0) * .64 + (sample.turbulence || 0) * .13, .09, 1.7)
    if (!sim.flood?.active) return energy
    // The velocity term can saturate already in whitewater. A deeper,
    // aerated column also radiates more energy at the same surface speed.
    const extra = sample.extra ?? sim.extra?.(z) ?? 0
    return energy*(1+.62*smooth(0,1.55,extra/Math.max(12,60*(params.flow??1))))
  }

  function environment(now, storm, lake) {
    const p = camera.position, wind = params.wind ?? 1
    const shore = smooth(126, 168, p.z)
    const height = Math.max(0, p.y - waterline(p.z))
    const sheltered = (ctx.game?.active && !ctx.game.launch) ? .78 : 1
    const dist = 1 / Math.hypot(1, height / 8)
    lakeVoice.ambienceLevel((.028 + .107 * shore) * (.74 + wind * .45) * dist * sheltered)
    const soft = lakeVoice.recorded && !below ? 1 - .67 * shore : 1
    const base = params.flow ?? 1, steady = Math.sqrt(base)
    const surging = sim.flood?.active
    const atLip = surging ? flowAt(base,LIP) : steady
    const depth = Math.max(0, waterline(p.z) - p.y)
    // Use the hydraulic taper across banks, toe and outflow. A channel
    // without the volume solver keeps its ordinary surface response.
    const pool = below && sim.pool?.sample ? poolWeight(p.x, p.z) : 0
    let surfaceCloud = 0
    if (below && pool < 1) {
      sim.sample(p.x, p.z, sample)
      surfaceCloud = (sample.foam || 0) / (1 + 1.4 * depth)
    }
    // Integrate the nearby channel to each side of the listener. Keep
    // the falls, canopy, boulders and discrete impacts in world space.
    const axes = camera.matrixWorld.elements, extent = Math.min(10, width(p.z))
    for (const v of field) {
      const falls = v.type === 'falls', trees = v.type === 'canopy'
      const dx = extent * v.lateral
      const z = falls ? v.landing.z :
        clamp(p.z + (trees ? v.offset : dx * axes[2] + v.offset * axes[0]), ZMIN, ZMAX)
      const c = center(z), w = width(z)
      const x = falls ? v.landing.x + v.landing.rx * v.lateral
        : trees ? c + v.lateral * (w + 4)
          : clamp(p.x + dx * axes[0] - v.offset * axes[2], c - w * .92, c + w * .92)
      const { distance, pan, rear } = locate(x, trees ? level(z)+7 : waterline(z), z)
      const flow = falls ? atLip : surging && !trees ? flowAt(base,z) : steady
      const attenuation = 1 / Math.sqrt(1 + (distance / (falls ? 26 : trees ? 38 : 7)) ** 2)
      const swell = .93 + .17 * noise(now * .61, v.phase * 19) + .075 * noise(now * 2.23, v.phase * 55)
      let intensity
      let cutoff = v.cutoff * (1 - rear * .48) / (1 + distance * (trees ? .006 : .013))
      if (trees) {
        intensity = (.74 + .32 * Math.sin(now * .42 + v.phase) +
          .16 * Math.sin(now * 1.25 + v.phase * 3)) * (1 + storm * 1.68) * (.46 + .54 * wind)
      } else if (falls) {
        intensity = swell * flow * (1 - .82 * lake)
      } else {
        intensity = swell * waterAt(x, z) * (1 - .57 * lake) * (1 + .55 * lake * (wind - 1))
        if (below && v.wetSend) {
          // Keep a little lapping water audible in quiet coves. Its
          // contribution falls away as the listener dives deeper.
          const near = lake * (.61 + .39 * wind) / Math.hypot(1, depth / 2.6)
          const lap = .39 + .074 * Math.sin(now * 1.31 + v.phase)
          let cloud = surfaceCloud
          if (pool > 0) {
            // Sample one cell across the listener's right axis. Model
            // independent bubble power as proportional to gas fraction.
            // A 2:1 compression curve preserves the mix at 10% gas.
            const side = .5 * poolGrid.dx * Math.sign(v.spread)
            sim.pool.sample(p.x + side * axes[0], p.z + side * axes[2], depth, plume)
            const density = clamp(plume.air || 0, 0, 1) / .10
            cloud += pool * (Math.sqrt(Math.sqrt(density)) - cloud)
            // In dense clouds the lower collective pulse dominates
            // isolated rings. Preserve their timing and soften the top.
            const pressure = 1 + .097 * depth // relative to the atmosphere
            const rolloff = 1 / Math.sqrt(1 + density / pressure)
            cutoff = Math.min(cutoff, immersedCutoff * (1 + pool * (rolloff - 1)))
          }
          // A steep interface crossing briefly drives both pressure paths.
          const pulse = .93 + .5 * noise(3.7 * now, v.phase)
          intensity = Math.max(intensity, near * swell * lap) +
            pulse * (2.26 * cloud + 2.7 * entry)
        }
      }
      const rate = trees ? v.rate : v.rate * (.84 + .16 * flow)
      const direct = .62 * pan
      // Only the two listener-relative channel probes keep a fixed
      // left/right offset. A world emitter must swap ears on a half turn.
      const bearing = trees ? .9 * pan : falls ? pan * (.62 + .56 * Math.abs(v.spread))
        : direct + v.spread * (1 - Math.abs(direct))
      mix(v, v.volume * attenuation * intensity * (trees ? 1 : soft), bearing, cutoff, rate, below && v.wetSend ? .049 : .155)
    }
    for (const w of weather) {
      const gust = .95 + .12 * Math.sin(now * .84 + w.side * .65) + .065 * Math.sin(now * 2.31)
      mix(w.patter, .017 * storm * gust, w.side * .76)
      mix(w.spray, .013 * storm * gust, w.side * .42, 4120 + 2400 * storm)
    }
    if (now >= nextTap && storm > .05) {
      hit('drops', storm * (.014 + .043 * random()), random() * 2 - 1, .83 + .48 * random())
      nextTap = now + (.056 + random() * .43) / storm
    }
    if (now >= nextBird && storm < .45) {
      sing(ac, random, bus)
      nextBird = now + 8 + random() * 19
    }
  }

  function ripples(now, lake, storm) {
    const p = camera.position, key = Math.floor(p.z / 14)
    // A real wavelet already has a turbulent tail. Avoid firing extra
    // synthetic impact transients at the same quiet lake shoreline.
    if (lakeVoice.recorded && p.z>152 && !below && storm<.3) {
      nextRipple = now + .34
      return
    }
    let nearest, best = 0
    // Randomize the active side of the boulder and weight selection by
    // apparent size. Upstream eddies dominate only while passing close.
    for (let k = key - 1; k <= key + 1; k++) {
      const bin = banks.get(k)
      if (!bin) continue
      for (const r of bin) {
        const d2 = (r.x - p.x) ** 2 + (r.z - p.z) ** 2
        let score = random() * Math.min(1.7, r.rx) / (4 + d2)
        if (sim.flood?.active) score*=1-.86*smooth(.03,.44,waterline(r.z)-r.y-r.ry)
        if (score > best && d2 < 19 ** 2) { best = score; nearest = r }
      }
    }
    if (nearest) {
      const r = nearest, x = r.x + (.5 - random()) * r.rx * 1.4, z = r.z - .92 * r.rz
      const loc = locate(x, waterline(z), z)
      const stress = waterAt(x, z)
      const gain = (.022 + .073 * stress) / Math.hypot(1, loc.distance / 5)
      const kind = stress > .83 && random() < .61 ? 'splash' : random() < .63 ? 'drops' : 'lap'
      hit(kind, gain, loc.pan, .76 + random() * .43)
      nextRipple = now + (.133 + .52 * random()) / (.72 + stress * .45)
    } else if (ctx.game?.active && ctx.game.lake && ctx.game.speed > 1.4 && !ctx.game.finished && !params.paused) {
      // The moving waterline is sampled on the hull below.
      nextRipple = now + .31
    } else {
      const elevation = Math.abs(p.y - waterline(p.z))
      const gain = (.021 + .035 * lake * (params.wind ?? 1) + .014 * storm) / Math.hypot(1, elevation / 4)
      hit('lap', gain, random() * 1.8 - .9, .72 + .28 * random())
      nextRipple = now + .31 + .77 * random()
    }
  }

  // Sample the forward shoulders used by chine.js even if the spray
  // mesh is absent (audio-only recorder). Positive speed closes the gap.
  function closing(p, r, fx, fz, side, dt) {
    const a = side ? .8 : .93, e = side * .58
    const x = p.x + a * fx + e * fz, z = p.z + a * fz - e * fx
    sim.sample(x, z, sample, true)
    const crest = waterline(z) + (sample.wave || 0) + (ctx.water?.surfaceAt?.(x, z, sample) ?? 0)
    const pitch = r.x || 0, heel = r.z || 0
    const gap = crest - p.y + a * Math.sin(pitch) +
      Math.cos(pitch) * ((side ? .09 : .06) * Math.cos(heel) - e * Math.sin(heel))
    const speed = dt ? (gap - previous[side]) / dt : 0
    previous[side] = gap
    return smooth(.16, side ? 1.08 : .59, speed) * smooth(-.08, .015, gap)
  }

  function vehicle(now) {
    const game = ctx.game, live = game?.active && !game.finished && !params.paused
    const driving = live && game.launch && !game.moored, paddling = live && !game.launch
    const speed = live ? Math.max(0, game.speed ?? 3.6) : 0
    const throttle = driving ? clamp(game.throttle ?? 0, 0, 1) : 0
    const blade = game?.blade
    const swing = paddling ? Math.sin(game.phase || 0) : 0
    const wet = paddling ? (blade?.wet ?? smooth(.56, .89, Math.abs(swing))) : 0
    const side = blade?.side ?? Math.sign(swing)
    // Older offline captures supply only the phase, with a fixed chase view.
    const tip = paddling && blade && Number.isFinite(blade.x + blade.y + blade.z) ?
      locate(blade.x, blade.y, blade.z) : { pan: .27 * swing, distance: 4 }
    const pan = clamp(tip.pan * 1.89, -.88, .88)
    const close = 1 / Math.hypot(1, Math.max(0, tip.distance - 3.5) / 6)
    // Hysteresis follows actual blade immersion. A missed frame can
    // cross from one side directly to the other without a dry sample.
    if (immersed && (!paddling || wet < .045 || side !== lastSide)) {
      lakeVoice.release(bladePan,!paddling)
      immersed = false
    }
    if (paddling && wet > .12 && !immersed && now >= nextCatch) {
      const entry = clamp(2.8 * (wet-previousWet),0,1)
      lakeVoice.catchBlade(pan,close,speed,entry)
      nextCatch = now + .23
      immersed = true
      lastSide = side
    }
    if (immersed) {
      bladePan = pan
      lakeVoice.pull(pan)
    }
    previousWet = wet

    const boat = game?.boat, position = live && boat?.position
    const yaw = boat?.rotation?.y ?? 0, fx = Math.sin(yaw), fz = Math.cos(yaw)
    const contact = (along, across) => position ?
      locate(position.x + fx * along + fz * across, position.y, position.z + fz * along - fx * across)
      : { pan: -across * .28, distance: 5, rear: 0 }
    const stern = contact(-1.86, 0)
    const proximity = 1 / Math.hypot(1, Math.max(0, stern.distance - 4) / 8.2)
    const advance = clamp(speed / 11.1, 0, 1)
    const slip = Math.max(0, throttle - advance)
    const load = driving ? .32 + .65 * Math.sqrt(throttle) + .25 * slip : 0
    const flutter = Math.sin(13.7 * now) + .6 * Math.sin(7.23 * now)
    const rpm = (660 + 2470 * (.59 * advance + .41 * throttle) +
      460 * Math.sqrt(throttle) + 534 * slip) * (1 + (.014 - .011 * throttle) * flutter)
    const rate = rpm / REFERENCE_RPM
    // The deck screens the transom. Keep the engine underfoot, while
    // attenuating the airborne exhaust and wash behind the listener.
    const screen = !driving || below ? 0 : .48 * stern.rear + (game.deck ? .16 : 0)
    const bass = load * proximity
    mix(craft.exhaust, .044 * bass * (1 - .18 * screen), stern.pan,
      (720 + 1260 * throttle) * (1 - screen), rate, .103)
    mix(craft.intake, .011 * bass * (.44 + throttle), contact(.12, 0).pan, 1320 + 2270 * throttle, rate, .103)
    // Prop aeration responds to torque sooner than the hull accelerates.
    const wash = driving ? proximity * (.09 + .64 * throttle + .3 * slip + .29 * advance) : 0
    mix(craft.prop, .021 * wash * (1 - .49 * screen), stern.pan,
      (1450 + advance * 2020) * (1 - screen), .66 + throttle * .35)
    let aeration = wash
    if (driving && below) {
      // Use the pulse and clearance of the visible propeller bubbles.
      // The shaft is drawn in slow motion, so its angle cannot set pitch.
      const t = game.elapsed ?? now
      const pulse = .86 + .13 * Math.sin(7.9 * t) + .078 * Math.sin(13.1 * t)
      if (position) sim.sample(position.x - 1.69 * fx, position.z - 1.69 * fz, sample)
      const clearance = position ? smooth(.23, .65, sample.depth ?? 1) : 1
      aeration *= .48 + .52 * Math.sqrt(throttle) * clearance * pulse / .86
    }
    mix(craft.cavitation, .018 * aeration, stern.pan, 3800, .52 + advance * .57)
    const track = live && game.lake && speed > .55 && position && boat.rotation
    const t = game?.elapsed ?? now
    const delta = t - previous.t
    const dt = track && previous.t >= 0 && previous.motor === driving && delta > 0 && delta < .24 &&
      Math.hypot(position.x - previous.x, position.z - previous.z) < 3 ? delta : 0
    // As in wake.js, yaw sweeps the stern opposite the loaded chine.
    // Reconstruct the transverse speed at the audio tick without a GPU read.
    let kick = 0
    if (dt && driving) {
      const omega = Math.sin(yaw - previous.yaw) / dt
      const sweep = ((position.x - previous.x) * fz - (position.z - previous.z) * fx) / dt - 1.85 * omega
      kick = clamp(.55 * sweep, -1, 1) * smooth(.03, .32, Math.abs(omega)) * smooth(.8, 3.7, speed)
    }
    previous.t = track ? t : -1
    if (track) {
      previous.x = position.x
      previous.z = position.z
      previous.yaw = yaw
      previous.motor = driving
    }
    const beam = driving ? .85 : .43
    const glide = proximity * Math.min(1, speed / (driving ? 10.5 : 5)) * (driving ? .018 : .0036)
    const impact = paddling ? game.bowImpact ?? 0 : 0
    const heel = clamp(-2.57 * (boat?.rotation?.z ?? 0), -.57, .57)
    let strike = 0, across = 0
    if (track && !driving) strike = closing(position, boat.rotation, fx, fz, 0, dt)
    for (const flank of [-1, 1]) {
      const chine = contact(-.58 - .21 * speed, beam * flank * (1 + 1.53 * advance))
      const pressure = track && driving ? closing(position, boat.rotation, fx, fz, flank, dt) : 0
      if (pressure > strike) { strike = pressure; across = flank * .58 }
      const throwSide = clamp(1 + flank * (heel + .65 * kick) + .24 * Math.max(0, flank * kick), .43, 1.8)
      const fan = driving ? throwSide ** .78 * (.81 + .38 * pressure + .073 * noise(3.2 * now, 11 * flank))
        : .92 + flank * clamp(.82 * heel, -.32, .32) + .17 * noise(3.2 * now, 11 * flank)
      const spray = glide * fan + .014 * impact * proximity
      const bearing = .86 * Math.tanh(3.5 * chine.pan)
      // Local +X points to port, as on the visible chine mesh.
      mix(flank > 0 ? craft.port : craft.starboard, spray, bearing,
        (3650 + 2740 * advance) * (1 - .4 * screen), undefined, .056)
    }
    // The creek boat already measures the closing speed against each
    // crest for the visible bow fan. Wait for contact before playing it.
    if (paddling && game.lake === false) {
      if (impact > .22 && now >= nextBow) {
        const where = contact(.93, 0)
        hit('splash', proximity * (.045 + .085 * impact), where.pan, .71)
        nextBow = now + .22
      }
    } else if (strike > .34 && speed > 1.4 && now >= nextBow && (driving || !lakeVoice.recorded)) {
      const where = contact(driving ? .8 : .93, across)
      hit('lap', glide * (1.08 + 3.52 * strike), where.pan * 1.34, .78 + advance * .24)
      nextBow = now + .19
    }
  }

  function update() {
    if (!enabled) return
    const now = ac.currentTime
    if (now - last < .027) return
    const elapsed = now - last
    last = now
    const under=ctx.belowSurface??ctx.submerged??(camera.position.z>=165 && camera.position.y<waterline(camera.position.z))
    const h = camera.position.y - waterline(camera.position.z)
    entry *= Math.exp(-elapsed / .15)
    if (under && !below && elapsed < .2 && !params.paused &&
        Number.isFinite(head) && Math.abs(head - h) < .42) {
      entry = smooth(.18, 1.12, (head - h) / elapsed)
      nextField = 0
    }
    head = h
    if(under!==below){
      below=under
      fade(waterFilter.frequency,below?545:21300,below?.023:.066)
      fade(air.gain, below ? .55 : 1, .05)
      fade(immersedSend.gain, below ? .58 : 0, .05)
    }
    const show=ctx.feature
    if(show?.active&&show.feature==='drain'&&!show.paused&&!params.paused){
      const eye=vortexState(show.time,sim.reservoir?.drop?.value??0,vortexEye)
      const {pan,distance}=locate(eye.x,waterline(eye.z)-.2*eye.depth,eye.z)
      const axes=camera.matrixWorld.elements
      vortex.update(show.time,eye.strength,pan,distance,Math.atan2(axes[2],axes[0]),eye.clock)
    }else vortex.stop()
    vehicle(now)
    const storm = clamp(params.storm ?? 0, 0, 1)
    const lake = smooth(140, 176, camera.position.z)
    if (now >= nextField) {
      environment(now, storm, lake)
      nextField = now + .064
    }
    if (now >= nextRipple) ripples(now, lake, storm)
  }
  return { setEnabled, update, splash, pauseVortex(){vortex?.stop()}, get ready(){return lakeVoice?.ready}, get recorded(){return !!lakeVoice?.recorded} }
}
