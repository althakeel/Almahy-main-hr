'use client';

export function BrandLogo({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/almahy-logo.png"
      alt="Al Mahy Legal Service"
      className={`brand-logo brand-logo--${size} ${className}`.trim()}
    />
  );
}
