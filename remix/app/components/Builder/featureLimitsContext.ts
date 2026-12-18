import React from 'react';
import { DEFAULT_FEATURE_LIMITS, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';

// The tier limits of whoever owns the page being drawn. A page brings them in
// its resolve response; everywhere else uses the default tier's entries.
export const FeatureLimitsContext = React.createContext<FeatureLimits>(DEFAULT_FEATURE_LIMITS);
export const useFeatureLimits = (): FeatureLimits => React.useContext(FeatureLimitsContext);

/** The tag an expanded Builder list sits in, so rows that arrive later hold
 * their place with an element that is valid there. */
export const AuthoredParentTag = React.createContext<string | undefined>(undefined);
