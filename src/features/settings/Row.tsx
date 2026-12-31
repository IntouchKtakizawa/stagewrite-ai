import type { ReactNode } from 'react';

export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="set-row"><span aria-hidden>{label}</span>{children}</div>;
