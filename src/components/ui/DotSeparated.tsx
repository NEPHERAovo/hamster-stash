import React from 'react';
import { cn } from '../../utils/cn';

export interface DotSeparatedProps {
  children: React.ReactNode;
  separator?: React.ReactNode;
  className?: string;
  separatorClassName?: string;
  as?: 'div' | 'span' | 'fragment';
}

function flattenChildren(children: React.ReactNode): React.ReactNode[] {
  const result: React.ReactNode[] = [];
  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean' || child === '') {
      return;
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.type === React.Fragment) {
      result.push(...flattenChildren(child.props.children));
      return;
    }
    result.push(child);
  });
  return result;
}

export const DotSeparated: React.FC<DotSeparatedProps> = ({
  children,
  separator = '·',
  className,
  separatorClassName,
  as = 'div',
}) => {
  const items = flattenChildren(children);
  if (items.length === 0 && as === 'fragment') {
    return null;
  }

  const content = items.map((item, index) => (
    <React.Fragment key={React.isValidElement(item) && item.key !== null ? item.key : index}>
      {index > 0 && (
        <span aria-hidden="true" className={cn('shrink-0 select-none', separatorClassName)}>
          {separator}
        </span>
      )}
      {item}
    </React.Fragment>
  ));

  if (as === 'fragment') {
    return <>{content}</>;
  }

  const Tag = as;
  return <Tag className={className}>{content}</Tag>;
};

export default DotSeparated;
