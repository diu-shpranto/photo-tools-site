import React from 'react';
import { renderToString } from 'react-dom/server';
import { App, ROUTES } from './App';
export { ROUTES };
export function render(path: string) { return renderToString(<App path={path} />); }
