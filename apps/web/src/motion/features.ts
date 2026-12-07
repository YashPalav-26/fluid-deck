/**
 * The motion feature bundle, kept in its own module so `LazyMotion` can load it
 * as a separate chunk. Layout and drag features are deliberately excluded: the
 * UI only animates opacity and transforms, and the initial JS budget has ~9 KB
 * of headroom, so the animation runtime must not sit in the entry bundle.
 */
import { domAnimation } from "motion/react";

export default domAnimation;
