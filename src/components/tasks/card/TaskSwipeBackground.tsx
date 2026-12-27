import { motion, type MotionValue } from 'framer-motion';
import { Check, RotateCcw, Trash2 } from 'lucide-react';

export interface TaskSwipeBackgroundProps {
  isEffectivelyDone: boolean;
  leftBgOpacity: MotionValue<number>;
  leftIconScale: MotionValue<number>;
  leftIconX: MotionValue<number>;
  rightBgOpacity: MotionValue<number>;
  rightIconScale: MotionValue<number>;
  rightIconX: MotionValue<number>;
}

/** Lo que asoma al deslizar una fila: a la derecha se completa, a la izquierda se borra. */
export function TaskSwipeBackground({
  isEffectivelyDone, leftBgOpacity, leftIconScale, leftIconX, rightBgOpacity, rightIconScale, rightIconX,
}: TaskSwipeBackgroundProps) {
  const Done = isEffectivelyDone ? RotateCcw : Check;
  return (
    <>
      <motion.div className={`task-swipe ${isEffectivelyDone ? 'is-undo' : 'is-complete'}`} style={{ opacity: leftBgOpacity }}>
        <motion.div style={{ scale: leftIconScale, x: leftIconX }}><Done size={24} strokeWidth={2.6} /></motion.div>
      </motion.div>
      <motion.div className="task-swipe is-delete" style={{ opacity: rightBgOpacity }}>
        <motion.div style={{ scale: rightIconScale, x: rightIconX }}><Trash2 size={22} strokeWidth={2.2} /></motion.div>
      </motion.div>
    </>
  );
}
