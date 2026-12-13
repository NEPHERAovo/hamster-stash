import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DotSeparated } from '../../src/components/ui/DotSeparated';

describe('DotSeparated', () => {
  it('filters falsy values while preserving 0 and inserts separators only between visible items', () => {
    const showHidden = false;
    const { container } = render(
      <DotSeparated className="meta-row" separatorClassName="custom-sep">
        <span>第一项</span>
        {showHidden && <span>隐藏项</span>}
        {null}
        {undefined}
        {''}
        <span>{0}</span>
        <span>第三项</span>
      </DotSeparated>
    );

    const seps = container.querySelectorAll('.custom-sep');
    expect(seps).toHaveLength(2);
    expect(seps[0]).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('第一项')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('第三项')).toBeInTheDocument();
  });

  it('flattens React fragments and avoids consecutive or trailing separators', () => {
    const showB = false;
    const { container } = render(
      <DotSeparated as="span" separatorClassName="sep">
        <span>A</span>
        <>
          {showB && <span>B</span>}
          <span>C</span>
        </>
        <>
          {null}
        </>
      </DotSeparated>
    );

    expect(container.firstElementChild?.tagName).toBe('SPAN');
    const seps = container.querySelectorAll('.sep');
    expect(seps).toHaveLength(1);
  });

  it('supports as="fragment" without adding a wrapper element', () => {
    const { container } = render(
      <div className="outer">
        <DotSeparated as="fragment" separatorClassName="frag-sep">
          <span>X</span>
          <span>Y</span>
        </DotSeparated>
      </div>
    );

    const outer = container.querySelector('.outer');
    expect(outer?.children).toHaveLength(3);
    expect(outer?.querySelectorAll('.frag-sep')).toHaveLength(1);
  });
});
