import React from 'react';
import { motion } from 'framer-motion';
import { HapticService } from '../../services/HapticService';

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  testId?: string;
}

export interface AppleSegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  fullWidth?: boolean;
  className?: string;
  ariaLabel?: string;
}

/** Elegir una de dos o tres vistas. La pastilla se desliza hasta la elegida. */
export function AppleSegmentedControl<T extends string = string>({
  options, value, onChange, fullWidth = false, className = '', ariaLabel = 'Cómo se ve',
}: AppleSegmentedControlProps<T>) {
  const layoutId = React.useId();
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`segmented ${fullWidth ? 'is-full ' : ''}${className}`.trim()}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={option.testId}
            className="segment"
            onClick={() => {
              if (selected) return;
              HapticService.selection();
              onChange(option.value);
            }}
          >
            {selected && <motion.span layoutId={`segment-${layoutId}`} className="segment-thumb" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
