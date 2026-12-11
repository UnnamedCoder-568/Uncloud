import { ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react';

export interface ImageNavigationProps {
  index: number;
  total: number;
  previous?: () => void;
  next?: () => void;
  all: () => void;
}

export default function ImageNavigation({ index, total, previous, next, all }: ImageNavigationProps) {
  return <nav className="image-batch-navigation" aria-label="Generated images">
    <button className="pill" onClick={all}><LayoutGrid size={15} /><span>All {total} images</span></button>
    <button className="pill pill-icon" aria-label="Previous image" disabled={!previous} onClick={previous}><ChevronLeft size={18} /></button>
    <span aria-live="polite" className="text-xs tabular-nums">{index + 1} / {total}</span>
    <button className="pill pill-icon" aria-label="Next image" disabled={!next} onClick={next}><ChevronRight size={18} /></button>
  </nav>;
}
