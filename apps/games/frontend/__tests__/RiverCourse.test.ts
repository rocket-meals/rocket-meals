import { RiverCourse, type PieceKind } from '../games/lake/endless/RiverCourse';

/** Follows the course like a kayak in the middle of the river, always taking the first arm. */
function ride(course: RiverCourse, length: number): void {
	const guard = { steps: 0 };
	while (course.mainChannel.samples[course.mainChannel.samples.length - 1].s < length && guard.steps < 200) {
		guard.steps += 1;
		course.extend(length);
		const fork = course.openFork;
		if (fork) course.choose(fork.arms[guard.steps % 2]);
	}
}

describe('RiverCourse', () => {
	it('is the same for the same seed and different for another', () => {
		const a = new RiverCourse(7);
		const b = new RiverCourse(7);
		const c = new RiverCourse(8);
		[a, b, c].forEach((course) => ride(course, 1500));
		const shape = (course: RiverCourse) => course.mainChannel.samples.slice(0, 1200).map((sample) => `${sample.x.toFixed(2)},${sample.level.toFixed(2)}`).join(' ');
		expect(shape(a)).toBe(shape(b));
		expect(shape(a)).not.toBe(shape(c));
	});

	it('keeps flowing downstream and downhill, so it never crosses itself', () => {
		[1, 2, 3, 4, 5].forEach((seed) => {
			const course = new RiverCourse(seed);
			ride(course, 4000);
			course.channels.forEach((channel) => {
				channel.samples.slice(1).forEach((sample, index) => {
					const previous = channel.samples[index];
					expect(sample.z).toBeGreaterThan(previous.z);
					expect(sample.level).toBeLessThanOrEqual(previous.level + 1e-9);
					expect(sample.half).toBeGreaterThan(3);
				});
			});
		});
	});

	it('builds every kind of piece over a long ride', () => {
		const seen = new Set<PieceKind>();
		[1, 2, 3].forEach((seed) => {
			const course = new RiverCourse(seed);
			ride(course, 5000);
			course.channels.forEach((channel) => channel.samples.forEach((sample) => seen.add(sample.kind)));
		});
		(['straight', 'bend', 'lbend', 'chute', 'fall', 'island', 'fork'] as PieceKind[]).forEach((kind) => expect(seen).toContain(kind));
	});

	it('drops several metres at once at a waterfall', () => {
		const course = new RiverCourse(3);
		ride(course, 5000);
		const drops = course.channels.flatMap((channel) =>
			channel.samples.slice(1).map((sample, index) => ({ kind: sample.kind, drop: channel.samples[index].level - sample.level })),
		);
		const falls = drops.filter((step) => step.kind === 'fall' && step.drop > 0);
		expect(falls.length).toBeGreaterThan(0);
		falls.forEach((step) => expect(step.drop).toBeGreaterThanOrEqual(3));
	});

	it('runs out straight below every waterfall, never into a fork, bend or rapid', () => {
		[1, 2, 3, 4, 5, 6, 7, 8].forEach((seed) => {
			const course = new RiverCourse(seed);
			ride(course, 5000);
			const feet = course.channels.flatMap((channel) =>
				channel.samples.flatMap((sample, index) => (sample.kind === 'fall' && channel.samples[index + 1]?.kind !== 'fall' && index + 16 < channel.samples.length ? [channel.samples.slice(index + 1, index + 16)] : [])),
			);
			expect(feet.length).toBeGreaterThan(0);
			feet.forEach((outrun) => {
				expect(outrun.every((sample) => sample.kind === 'straight')).toBe(true);
				expect(Math.abs(outrun[outrun.length - 1].heading - outrun[0].heading)).toBeLessThan((5 * Math.PI) / 180);
			});
		});
	});

	it('waits at a fork until the kayak is in one arm, then ends the other one', () => {
		const course = new RiverCourse(11);
		const guard = { steps: 0 };
		while (!course.openFork && guard.steps < 100) {
			guard.steps += 1;
			course.extend(course.mainChannel.samples[course.mainChannel.samples.length - 1].s + 200);
		}
		const fork = course.openFork;
		expect(fork).not.toBeNull();
		if (!fork) return;
		const before = course.mainChannel.samples.length;
		course.extend(1e6);
		expect(course.mainChannel.samples.length).toBe(before);

		const right = course.channels[fork.arms[1]];
		const atSplit = right.samples[3];
		expect(course.follow(atSplit.x, atSplit.z)).toBeNull();
		const inArm = right.samples[60];
		expect(course.follow(inArm.x, inArm.z)).toBe(fork.arms[1]);
		expect(course.channels[fork.arms[0]].ended).toBe(true);
		expect(course.mainChannel.id).toBe(fork.arms[1]);
		course.extend(inArm.s + 500);
		expect(course.mainChannel.samples[course.mainChannel.samples.length - 1].s).toBeGreaterThanOrEqual(inArm.s + 500);
	});

	it('finds the nearest point of the river, also in tight bends', () => {
		const course = new RiverCourse(5);
		ride(course, 2000);
		const channel = course.mainChannel;
		channel.samples.filter((_, index) => index % 97 === 0).forEach((sample) => {
			const side = { x: sample.x + Math.cos(sample.heading) * 3, z: sample.z - Math.sin(sample.heading) * 3 };
			const found = course.nearest(channel, side.x, side.z);
			expect(found.distance).toBeLessThanOrEqual(3.01);
		});
	});
});
