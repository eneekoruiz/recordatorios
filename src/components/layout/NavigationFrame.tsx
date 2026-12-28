import { motion, AnimatePresence, useDragControls, useMotionValue, animate } from 'framer-motion';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { HapticService } from '../../services/HapticService';

interface NavigationFrameProps {
  children: ReactNode;
  canGoBack: boolean;
  onBack: () => void;
  viewKey: string;
}

export function NavigationFrame({
  children,
  canGoBack,
  onBack,
  viewKey,
}: NavigationFrameProps) {
  const [screenWidth, setScreenWidth] = useState(() => 
    typeof window !== 'undefined' ? window.innerWidth : 400
  );
  const dragControls = useDragControls();
  // Posición del gesto «deslizar desde el borde para volver» (como en iOS): mientras se arrastra,
  // el sidebar asoma por detrás (clase y variable CSS en <body>), y al soltar la página sale
  // deslizándose en vez de volver de golpe.
  const swipeX = useMotionValue(0);
  useEffect(() => {
    const unsubscribe = swipeX.on('change', (x) => {
      const p = Math.max(0, Math.min(1, x / Math.max(1, screenWidth)));
      document.body.style.setProperty('--swipe-p', p.toFixed(3));
    });
    return () => {
      unsubscribe();
      document.body.classList.remove('nav-swiping');
      document.body.style.removeProperty('--swipe-p');
    };
  }, [swipeX, screenWidth]);
  const endSwipe = () => {
    document.body.classList.remove('nav-swiping');
    document.body.style.removeProperty('--swipe-p');
  };

  // Keep screenWidth in sync so drag constraints stay correct after orientation change
  useEffect(() => {
    const update = () => setScreenWidth(window.innerWidth);
    const delayed = () => setTimeout(update, 100);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', delayed);
    if (screen.orientation) screen.orientation.addEventListener('change', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', delayed);
      if (screen.orientation) screen.orientation.removeEventListener('change', update);
    };
  }, []);

  // Intercept normal browser back button / Android gesture
  useEffect(() => {
    if (!canGoBack) return;

    const handlePopState = (event: PopStateEvent) => {
      event.preventDefault();
      onBack?.();
    };

    window.history.pushState({ navigationFrame: true }, '');
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [canGoBack, onBack]);

  const handleBackTrigger = () => {
    HapticService.selection();
    onBack?.();
  };

  return (
    <div className="nav-frame">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={viewKey || 'default_view'}
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.015 }}
          transition={{ duration: 0.2, ease: [0.25, 1, 0.5, 1] }}
          className="nav-view"
          drag={canGoBack ? "x" : false}
          dragListener={false}
          dragControls={dragControls}
          dragConstraints={canGoBack ? { left: 0, right: screenWidth } : undefined}
          dragElastic={canGoBack ? { left: 0, right: 0.05 } : undefined}
          dragMomentum={false}
          whileDrag={canGoBack ? {
            boxShadow: '-22px 0 52px rgba(0, 0, 0, 0.22), -4px 0 14px rgba(0, 0, 0, 0.10)',
            cursor: 'grabbing',
          } : undefined}
          onDragStart={canGoBack ? () => document.body.classList.add('nav-swiping') : undefined}
          onDragEnd={canGoBack ? (_e, info) => {
            const threshold = typeof window !== 'undefined' ? window.innerWidth * 0.35 : 150;
            if (info.offset.x > threshold || info.velocity.x > 300) {
              // Termina de salir por la derecha y entonces vuelve a la lista de listas.
              animate(swipeX, screenWidth, { type: 'tween', duration: 0.18, ease: [0.25, 1, 0.5, 1] }).then(() => {
                // El gesto ya ha mostrado las listas: sin animación de entrada repetida.
                document.body.classList.add('nav-swiped-back');
                setTimeout(() => document.body.classList.remove('nav-swiped-back'), 400);
                handleBackTrigger();
                swipeX.set(0);
                endSwipe();
              });
            } else {
              animate(swipeX, 0, { type: 'spring', stiffness: 520, damping: 42 }).then(endSwipe);
            }
          } : undefined}
          style={{ x: swipeX }}
        >
          {canGoBack && <div className="nav-edge" onPointerDown={(e) => dragControls.start(e)} />}
          <div className="nav-page">{children}</div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
