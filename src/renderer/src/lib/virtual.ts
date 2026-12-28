import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const DEFAULT_THRESHOLD = 40;
const DEFAULT_OVERSCAN_ROWS = 2;

export interface GridVirtualOptions {
  itemCount: number;
  minColumnWidth: number;
  gap: number;
  /** Altura estimada da linha em função da largura da coluna (usada antes da primeira medição). */
  estimateRowHeight: (columnWidth: number) => number;
  /** Só virtualiza acima deste número de itens. */
  threshold?: number;
  overscanRows?: number;
  /** Seletor do elemento com rolagem (padrão: o conteúdo principal do app). */
  scrollSelector?: string;
  enabled?: boolean;
}

export interface GridVirtualResult {
  virtualized: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  columns: number;
  startIndex: number;
  endIndex: number;
  paddingTop: number;
  paddingBottom: number;
  scrollToIndex(index: number, options?: { block?: 'start' | 'center' }): void;
}

interface GridLayoutState {
  columns: number;
  rowHeight: number;
  startRow: number;
  endRow: number;
  paddingTop: number;
  paddingBottom: number;
}

const EMPTY_GRID_LAYOUT: GridLayoutState = {
  columns: 1,
  rowHeight: 200,
  startRow: 0,
  endRow: 0,
  paddingTop: 0,
  paddingBottom: 0,
};

/**
 * Virtualização de uma grade de cards dentro da rolagem principal da página.
 * Mantém espaçadores (padding top/bottom) para a barra de rolagem refletir a lista inteira.
 */
export function useVirtualGrid(opts: GridVirtualOptions): GridVirtualResult {
  const {
    itemCount,
    minColumnWidth,
    gap,
    estimateRowHeight,
    threshold = DEFAULT_THRESHOLD,
    overscanRows = DEFAULT_OVERSCAN_ROWS,
    scrollSelector = '.app-content',
    enabled = true,
  } = opts;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const virtualized = enabled && itemCount > threshold;
  const [layout, setLayout] = useState<GridLayoutState>(EMPTY_GRID_LAYOUT);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const estimateRef = useRef(estimateRowHeight);
  estimateRef.current = estimateRowHeight;

  const compute = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = Math.max(0, el.clientWidth || el.getBoundingClientRect().width);
    if (!width) return;
    const columns = Math.max(1, Math.floor((width + gap) / (minColumnWidth + gap)));
    const columnWidth = (width - gap * (columns - 1)) / columns;
    let rowHeight = Math.max(40, Math.round(estimateRef.current(columnWidth)));
    const first = el.firstElementChild as HTMLElement | null;
    if (first && first.offsetHeight > 20) rowHeight = first.offsetHeight;
    const rowCount = Math.max(0, Math.ceil(itemCount / columns));
    if (!virtualized || !rowCount) {
      setLayout((prev) =>
        prev.columns === columns && prev.rowHeight === rowHeight && prev.startRow === 0 && prev.endRow === rowCount && prev.paddingTop === 0 && prev.paddingBottom === 0
          ? prev
          : { columns, rowHeight, startRow: 0, endRow: rowCount, paddingTop: 0, paddingBottom: 0 },
      );
      return;
    }
    const stride = rowHeight + gap;
    const parent = el.closest(scrollSelector) as HTMLElement | null;
    let visibleTop = 0;
    let visibleHeight = 0;
    if (parent) {
      const elRect = el.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      visibleTop = parentRect.top - elRect.top;
      visibleHeight = parent.clientHeight;
    } else {
      const rect = el.getBoundingClientRect();
      visibleTop = -rect.top;
      visibleHeight = window.innerHeight;
    }
    const overscan = overscanRows * stride;
    let startRow = Math.floor((visibleTop - overscan) / stride);
    let endRow = Math.ceil((visibleTop + visibleHeight + overscan) / stride);
    startRow = Math.max(0, Math.min(rowCount, startRow));
    endRow = Math.max(startRow, Math.min(rowCount, endRow));
    const paddingTop = startRow * stride;
    const paddingBottom = (rowCount - endRow) * stride;
    setLayout((prev) =>
      prev.columns === columns &&
      prev.rowHeight === rowHeight &&
      prev.startRow === startRow &&
      prev.endRow === endRow &&
      prev.paddingTop === paddingTop &&
      prev.paddingBottom === paddingBottom
        ? prev
        : { columns, rowHeight, startRow, endRow, paddingTop, paddingBottom },
    );
  }, [gap, itemCount, minColumnWidth, overscanRows, scrollSelector, virtualized]);

  useLayoutEffect(() => {
    if (!virtualized) {
      compute();
      return;
    }
    compute();
    const el = containerRef.current;
    if (!el) return;
    const parent = el.closest(scrollSelector) as HTMLElement | null;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        compute();
      });
    };
    parent?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule);
      observer.observe(el);
      if (parent) observer.observe(parent);
    }
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      parent?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [compute, scrollSelector, virtualized]);

  const scrollToIndex = useCallback(
    (index: number, options?: { block?: 'start' | 'center' }) => {
      const el = containerRef.current;
      if (!el) return;
      const safeIndex = Math.max(0, Math.min(Math.max(0, itemCount - 1), index));
      if (!virtualized) {
        const child = el.children[safeIndex] as HTMLElement | undefined;
        child?.scrollIntoView({ block: options?.block === 'center' ? 'center' : 'nearest', behavior: 'smooth' });
        return;
      }
      const parent = el.closest(scrollSelector) as HTMLElement | null;
      const columns = Math.max(1, layoutRef.current.columns);
      const row = Math.floor(safeIndex / columns);
      const stride = layoutRef.current.rowHeight + gap;
      const elRect = el.getBoundingClientRect();
      if (parent) {
        const parentRect = parent.getBoundingClientRect();
        const elTopInContent = parent.scrollTop + (elRect.top - parentRect.top);
        const rowTop = elTopInContent + row * stride;
        const target =
          options?.block === 'center'
            ? rowTop - parent.clientHeight / 2 + layoutRef.current.rowHeight / 2
            : rowTop - 16;
        parent.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
      } else {
        const rowTop = elRect.top + window.scrollY + row * stride;
        window.scrollTo({ top: Math.max(0, rowTop - 16), behavior: 'smooth' });
      }
    },
    [gap, itemCount, scrollSelector, virtualized],
  );

  const rowCount = Math.max(0, Math.ceil(itemCount / Math.max(1, layout.columns)));
  const startIndex = virtualized ? Math.min(itemCount, layout.startRow * Math.max(1, layout.columns)) : 0;
  const endIndex = virtualized ? Math.min(itemCount, Math.max(startIndex, layout.endRow * Math.max(1, layout.columns))) : itemCount;

  return {
    virtualized,
    containerRef,
    columns: layout.columns,
    startIndex,
    endIndex,
    paddingTop: virtualized ? layout.paddingTop : 0,
    paddingBottom: virtualized ? layout.paddingBottom : 0,
    scrollToIndex,
  };
}

export interface ListVirtualOptions {
  itemCount: number;
  estimateRowHeight: number;
  gap?: number;
  threshold?: number;
  overscan?: number;
  enabled?: boolean;
}

export interface ListVirtualResult {
  virtualized: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  startIndex: number;
  endIndex: number;
  paddingTop: number;
  paddingBottom: number;
  scrollToIndex(index: number, options?: { block?: 'start' | 'center' }): void;
}

interface ListLayoutState {
  rowHeight: number;
  startIndex: number;
  endIndex: number;
  paddingTop: number;
  paddingBottom: number;
}

const EMPTY_LIST_LAYOUT: ListLayoutState = { rowHeight: 70, startIndex: 0, endIndex: 0, paddingTop: 0, paddingBottom: 0 };

/** Virtualização de uma lista com rolagem própria (ex.: capítulos de mangá). */
export function useVirtualList(opts: ListVirtualOptions): ListVirtualResult {
  const {
    itemCount,
    estimateRowHeight,
    gap = 6,
    threshold = 60,
    overscan = 4,
    enabled = true,
  } = opts;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualized = enabled && itemCount > threshold;
  const [layout, setLayout] = useState<ListLayoutState>(EMPTY_LIST_LAYOUT);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const estimateRef = useRef(estimateRowHeight);
  estimateRef.current = estimateRowHeight;

  const compute = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    let rowHeight = Math.max(24, Math.round(estimateRef.current));
    const first = el.firstElementChild as HTMLElement | null;
    if (first && first.offsetHeight > 16) rowHeight = first.offsetHeight;
    if (!virtualized || itemCount <= 0) {
      setLayout((prev) =>
        prev.rowHeight === rowHeight && prev.startIndex === 0 && prev.endIndex === itemCount && prev.paddingTop === 0 && prev.paddingBottom === 0
          ? prev
          : { rowHeight, startIndex: 0, endIndex: itemCount, paddingTop: 0, paddingBottom: 0 },
      );
      return;
    }
    const stride = rowHeight + gap;
    const viewHeight = Math.max(1, el.clientHeight);
    const scrollTop = Math.max(0, el.scrollTop);
    let startIndex = Math.floor((scrollTop - overscan * stride) / stride);
    let endIndex = Math.ceil((scrollTop + viewHeight + overscan * stride) / stride);
    startIndex = Math.max(0, Math.min(itemCount, startIndex));
    endIndex = Math.max(startIndex, Math.min(itemCount, endIndex));
    const paddingTop = startIndex * stride;
    const paddingBottom = (itemCount - endIndex) * stride;
    setLayout((prev) =>
      prev.rowHeight === rowHeight &&
      prev.startIndex === startIndex &&
      prev.endIndex === endIndex &&
      prev.paddingTop === paddingTop &&
      prev.paddingBottom === paddingBottom
        ? prev
        : { rowHeight, startIndex, endIndex, paddingTop, paddingBottom },
    );
  }, [gap, itemCount, overscan, virtualized]);

  useLayoutEffect(() => {
    compute();
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        compute();
      });
    };
    el.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule);
      observer.observe(el);
    }
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      el.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [compute]);

  const scrollToIndex = useCallback(
    (index: number, options?: { block?: 'start' | 'center' }) => {
      const el = scrollRef.current;
      if (!el) return;
      const safeIndex = Math.max(0, Math.min(Math.max(0, itemCount - 1), index));
      if (!virtualized) {
        const child = el.children[safeIndex] as HTMLElement | undefined;
        child?.scrollIntoView({ block: options?.block === 'center' ? 'center' : 'nearest', behavior: 'smooth' });
        return;
      }
      const stride = layoutRef.current.rowHeight + gap;
      const targetTop = safeIndex * stride;
      const top =
        options?.block === 'center'
          ? targetTop - el.clientHeight / 2 + layoutRef.current.rowHeight / 2
          : targetTop;
      el.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    },
    [gap, itemCount, virtualized],
  );

  return {
    virtualized,
    scrollRef,
    startIndex: virtualized ? Math.min(itemCount, layout.startIndex) : 0,
    endIndex: virtualized ? Math.min(itemCount, Math.max(layout.startIndex, layout.endIndex)) : itemCount,
    paddingTop: virtualized ? layout.paddingTop : 0,
    paddingBottom: virtualized ? layout.paddingBottom : 0,
    scrollToIndex,
  };
}
