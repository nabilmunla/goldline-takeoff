// v0.24 the styles of its new parts. A module of its own, imported after styles.css: a glob in main.tsx itself is put before
// main.tsx's own imports by the build, and of two equal rules the old one won in the app. (Taken in here, not by the
// components: the tests load those in plain node.)
import.meta.glob('./takeoff/r24-*.css', { eager: true });
