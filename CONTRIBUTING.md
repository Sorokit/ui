# Contributing to Sorokit UI

## Setup

```bash
npm install
npm run dev
```

## Code Standards

- Write TypeScript with strict mode enabled
- Follow the existing code style (use ESLint)
- All components must be exported with full JSDoc comments
- Test all public APIs

## Development Workflow

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Commit changes: `git commit -m "feat: description"`
4. Push to fork: `git push origin feat/your-feature`
5. Open a Pull Request

## Testing

### Running Tests

Run the full test suite:
```bash
npm run test
```

Run tests in watch mode:
```bash
npm run test:watch
```

Run tests with coverage:
```bash
npm run test:coverage
```

Open the interactive Vitest UI:
```bash
npm run test:ui
```

### Test configuration

Vitest, React Testing Library and jsdom are configured in the `test` block of
`vite.config.ts`. The shared setup file is `src/test/setup.ts`: it registers the
jest-dom matchers, cleans the DOM between tests, and provides the jsdom shims
(`localStorage`, `ResizeObserver`, pointer capture) the component suite needs.
Add new environment-level shims there rather than at the top of individual test
files, and keep `src/test/placeholder.test.tsx` passing as a quick check that
the harness itself still works.

### Test File Conventions

- Test files live alongside source files: `src/components/MyComponent.test.ts`
- Use `.test.ts` or `.test.tsx` extension
- Use Vitest for unit tests and Vitest's mocking utilities
- Use `@testing-library/react` for component tests

### Testing with SorokitProvider

Most components require `SorokitProvider` context. Use the `renderWithProvider` helper:

```typescript
import { render } from '@testing-library/react';
import { renderWithProvider } from './test-utils';
import { MyComponent } from './MyComponent';

describe('MyComponent', () => {
  it('should render with provider', () => {
    const { getByText } = renderWithProvider(<MyComponent />);
    expect(getByText('content')).toBeInTheDocument();
  });
});
```

### Testing Error States and Recovery (#1086)

Always test error states and recovery paths in your tests. This ensures the UI gracefully handles failures:

```typescript
describe('MyComponent Error Handling', () => {
  it('displays error message when API call fails', async () => {
    const failingClient = {
      account: {
        getAccount: vi.fn().mockResolvedValue({
          data: null,
          error: 'Failed to fetch account'
        })
      }
    };

    renderWithProvider(<MyComponent />, { client: failingClient });
    
    await waitFor(() => {
      expect(screen.getByText(/failed to fetch/i)).toBeInTheDocument();
    });
  });

  it('allows retry after a failed operation', async () => {
    const flakeyClient = {
      account: {
        getAccount: vi
          .fn()
          .mockResolvedValueOnce({ data: null, error: 'Network error' })
          .mockResolvedValueOnce({ data: { sequence: '123' }, error: null })
      }
    };

    renderWithProvider(<MyComponent />, { client: flakeyClient });
    
    // First attempt fails
    await waitFor(() => {
      expect(screen.getByText(/network error/i)).toBeInTheDocument();
    });

    // User clicks retry
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    // Second attempt succeeds
    await waitFor(() => {
      expect(screen.getByText('123')).toBeInTheDocument();
    });
  });
});
```

### Mocking getClient()

Mock the Sorokit client for isolated component tests:

```typescript
import { vi } from 'vitest';
import { getClient } from '../lib/client';

vi.mock('../lib/client', () => ({
  getClient: vi.fn(() => ({
    connect: vi.fn().mockResolvedValue('G...'),
    invokeContract: vi.fn().mockResolvedValue({ data: null }),
    getEvents: vi.fn().mockResolvedValue([]),
  })),
}));

describe('MyComponent', () => {
  it('should call client on mount', async () => {
    renderWithProvider(<MyComponent />);
    await waitFor(() => {
      expect(getClient).toHaveBeenCalled();
    });
  });
});
```

### Mocking SorokitProvider

For full integration tests, use `renderWithProvider`:

```typescript
import { renderWithProvider } from './test-utils';

const mockClient = {
  connect: vi.fn().mockResolvedValue('GBRP...'),
  invokeContract: vi.fn().mockResolvedValue({ data: { value: '123' } }),
};

describe('MyComponent', () => {
  it('should display contract data', async () => {
    const { getByText } = renderWithProvider(
      <MyComponent />,
      { client: mockClient }
    );
    
    await waitFor(() => {
      expect(getByText('123')).toBeInTheDocument();
    });
  });
});
```

## Continuous Integration

Every push and pull request runs `.github/workflows/test.yml`, which enforces
the following checks (all must pass before a PR can be merged):

| Step           | Command                                  | Purpose                                                              |
| -------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| Lint           | `npm run lint`                           | ESLint over `.ts`/`.tsx` sources.                                    |
| Typecheck      | `npm run typecheck`                      | Catches type errors across the **full** source tree, not just the build entrypoint. |
| Build          | `npm run build`                          | Produces the library bundle in `dist/`.                             |
| Bundle size    | `npm run size`                           | Fails if the published bundle exceeds the **50 KB gzipped** budget. |
| Verify exports | `npm run test:exports`                   | Type-checks `src/verify-exports.ts` so the public API can't silently break. |
| Tests          | `npm test`                               | Runs the Vitest suite.                                              |

### Bundle size budget

Bundle size is tracked with [`size-limit`](https://github.com/ai/size-limit).
The budget is configured in the `size-limit` field of `package.json` and is
currently **50 KB gzipped** for each of the ES and CommonJS bundles. Run it
locally after a build:

```bash
npm run build
npm run size
```

If a change pushes the bundle over budget, the check fails with a clear message
showing the current size versus the limit. Avoid this by keeping runtime
dependencies in `devDependencies` where possible and lazy-loading heavy assets.

### Lighthouse performance regression checks

Automated Lighthouse audits run on push and pull requests via
`.github/workflows/lighthouse.yml` using the budgets configured in
`lighthouserc.json` (tracking Performance, Accessibility, Best Practices, SEO,
and Core Web Vitals such as LCP, FCP, CLS, TBT, and Speed Index). Reports are
uploaded as CI artifacts (`lighthouse-reports`) and regressions beyond the
configured thresholds fail the build. Run locally with:

```bash
npm run perf:lighthouse
npm run perf:lighthouse:check
```

## Code Review

- All PRs must have at least one approval
- CI checks must pass (lint, typecheck, build, bundle size, exports, tests)
- New components must include JSDoc comments
- Breaking changes need documentation updates

## State Management Best Practices (#1084)

### Handling Loading, Error, and Success States

When components fetch data or perform async operations, always handle three states:

```typescript
export function MyComponent() {
  const { isLoading, error, data } = useSomeData();

  if (isLoading) {
    return <Skeleton className="h-6 w-24" />;
  }

  if (error) {
    return (
      <div role="alert" className="text-red-600">
        <p>Failed to load data: {error}</p>
        <button onClick={() => refetch()}>Try again</button>
      </div>
    );
  }

  if (!data) {
    return <p>No data available</p>;
  }

  return <div>{/* render data */}</div>;
}
```

### Error Boundary Pattern

Always wrap context-dependent components with error boundaries to prevent full app crashes:

```typescript
<ErrorBoundary fallback={<ErrorScreen />}>
  <MyComponent />
</ErrorBoundary>
```

### Empty States

Handle empty states separately from error states:

```typescript
if (isLoading) return <Skeleton />;
if (error) return <ErrorMessage error={error} />;
if (!data || data.length === 0) {
  return <EmptyState message="No items found" />;
}
return <ItemList items={data} />;
```

### Null Safety

Use optional chaining and nullish coalescing to prevent undefined errors:

```typescript
// Good
const balance = account?.balances?.[0]?.amount ?? '0';

// Avoid
const balance = account.balances[0].amount; // Crashes if account or balances is null
```

### Conditional Rendering

Always verify data exists before rendering:

```typescript
// Good
{account && <AccountInfo account={account} />}

// Avoid
<AccountInfo account={account} /> {/* Crashes if account is null */}
```

## Async Race Conditions and State Management

When working with asynchronous operations (network calls, timers), be aware of potential race conditions:

- **Issue #1087**: Use `AbortController` to cancel in-flight requests when components unmount or state changes
- Always clean up timers and listeners in component cleanup functions
- Test rapid state changes to catch race conditions early

### Common Race Condition Scenarios

1. **Network request arrives after unmount**: Component fetches data on mount, but unmounts before the response arrives. The component tries to update state, causing a memory leak warning.
   
   **Solution**: Cancel the request or check if component is still mounted before updating state.

2. **Multiple rapid state updates**: User triggers multiple updates in quick succession (e.g., rapid network switches), causing inconsistent state.
   
   **Solution**: Use debouncing or ensure state transitions are atomic.

3. **Stale closures in event handlers**: Event handlers capture state from an earlier render, leading to stale data being used.
   
   **Solution**: Use `useCallback` with proper dependency arrays, or access current state from refs when necessary.

## Questions?

Open an issue or ask in discussions. We're here to help!
