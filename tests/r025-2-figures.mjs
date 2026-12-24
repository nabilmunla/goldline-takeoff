// r025 audit 2: every way of drawing against a figure worked out by hand (metres at 1:100)
import { run, sleep } from './r025-lib.mjs';
const near = (a, b, t = 0.011) => Math.abs(a - b) <= t;
const say = (ok, what, got, want) => console.log((ok ? 'ok    ' : 'WRONG ') + what + ': ' + got + ' (by hand ' + want + ')');
await run('a2', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const it = async (n) => (await t.items()).find((x) => x.name === n) ?? {};
  // area by rectangle: 8 x 5
  await t.key('a', 'r'); console.log('bar rect:', await t.bar());
  await t.c(3, 3); await t.go(11, 8); console.log('live:', await t.bar()); await t.c(11, 8); let q = await it('Area 1'); say(near(q.area, 40) && near(q.perim, 26), 'rectangle 8 x 5', q.area + ' / ' + q.perim, '40 / 26');
  // a second shape goes into the same take-off: a circle r 2
  await t.key('o'); await t.c(15, 6); await t.go(17, 6); console.log('live:', await t.bar()); await t.c(17, 6); q = await it('Area 1'); say(near(q.area, 40 + Math.PI * 4, 0.05) && near(q.perim, 26 + Math.PI * 4, 0.03), '+ circle r 2', q.area + ' / ' + q.perim, (40 + Math.PI * 4).toFixed(3) + ' / ' + (26 + Math.PI * 4).toFixed(3));
  // L shape, corner by corner, closed on its first corner
  await t.key('p'); for (const c of [[3, 11], [9, 11], [9, 14], [6, 14], [6, 17], [3, 17], [3, 11]]) await t.c(...c);
  q = await it('Area 1'); say(near(q.area, 67 + Math.PI * 4, 0.05), '+ L 27', q.area, (67 + Math.PI * 4).toFixed(3));
  console.log('bar after a shape:', await t.bar());
  // bay with a round end by arc: 6x4 + half circle r 2
  await t.c(18, 15); await t.c(12, 15); await t.c(12, 11); await t.c(18, 11); await t.key('a'); console.log('bar arc 1:', await t.bar()); await t.c(18, 15); console.log('bar arc 2:', await t.bar()); await t.shot('01-arc'); await t.c(20, 13); await sleep(200);
  q = await it('Area 1'); const bay = 24 + Math.PI * 2; say(near(q.area, 67 + Math.PI * 4 + bay, 0.06), '+ bay with an arc ' + bay.toFixed(3), q.area, (67 + Math.PI * 4 + bay).toFixed(3));
  console.log('bar after the arc shape (still arc?):', await t.bar());
  await t.shot('02-areas');
  await t.key('Escape', 'Escape', 'Escape');
  // length: 10 m, typed 4.2 m, 4200 mm
  await t.key('l'); console.log('bar length:', await t.bar()); await t.c(22, 3); await t.c(32, 3); await t.go(32, 9); await t.key('4', '.', '2'); console.log('typed:', await t.bar()); await t.shot('03-typed'); await t.key('Enter'); console.log('after typed:', await t.bar()); await t.key('Enter');
  q = await it('Length 1'); say(near(q.len, 14.2), 'length 10 + typed 4.2', q.len, 14.2);
  // length by rectangle and circle
  await t.key('r'); await t.c(3, 3); await t.c(11, 8); q = await it('Length 1'); say(near(q.len, 40.2), '+ rectangle outline 26', q.len, 40.2);
  await t.key('o'); await t.c(15, 6); await t.c(17, 6); q = await it('Length 1'); say(near(q.len, 40.2 + Math.PI * 4, 0.03), '+ circle outline', q.len, (40.2 + Math.PI * 4).toFixed(3));
  await t.key('Escape', 'Escape', 'Escape');
  // a typed length on a rectangle: what does 4 + Enter make?
  await t.key('a', 'r'); await t.c(24, 14); await t.go(34, 21.5); await t.key('4'); console.log('rect typed 4:', await t.bar()); await t.shot('04-rect-typed'); await t.key('Enter'); await sleep(200);
  const s = (await t.shapes()).at(-1); console.log('rectangle after typing 4:', JSON.stringify(s?.pts)); console.log(JSON.stringify(await it('Area 2')));
  // Enter with one corner of a rectangle / the centre of a circle down
  await t.c(24, 14); await t.go(30, 18); await t.key('Enter'); console.log('Enter mid rectangle:', await t.bar()); await t.key('Escape');
  await t.key('o'); await t.c(24, 14); await t.go(30, 18); await t.key('Enter'); console.log('Enter mid circle:', await t.bar()); await t.shot('05-circle-enter'); await t.key('3', 'Enter'); await sleep(200); console.log('circle typed 3:', JSON.stringify(await it('Area 2')));
});
