import React from 'react';

export const TaskSkeletonLoader: React.FC = () => {
  return (
    <div
      className="skeleton-container"
      style={{ padding: '24px', width: '100%', maxWidth: '800px', margin: '0 auto' }}
    >
      <div
        className="skeleton-pulse"
        style={{ width: '180px', height: '32px', borderRadius: '14px', marginBottom: '22px' }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '16px 20px',
              borderRadius: '16px',
              height: '72px',
              gap: '16px',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div
              className="skeleton-pulse"
              style={{ width: '22px', height: '22px', borderRadius: '50%', flexShrink: 0 }}
            />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div
                className="skeleton-pulse"
                style={{ width: `${55 + (i % 3) * 14}%`, height: '15px', borderRadius: '6px' }}
              />
              <div
                className="skeleton-pulse"
                style={{ width: '36%', height: '11px', borderRadius: '999px' }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
