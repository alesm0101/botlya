import { useLocation } from 'react-router'

/** Renders the router's current location (path + query) so a test can
 *  assert where the app navigated: `findByTestId('location')`. */
export function LocationProbe({ testId = 'location' }: { testId?: string }) {
  const { pathname, search } = useLocation()
  return <p data-testid={testId}>{pathname + search}</p>
}
