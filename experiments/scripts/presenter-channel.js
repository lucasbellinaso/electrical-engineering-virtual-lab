// EEVL Scripts schema adapter for the shared presenter transport.
import { createPresenterHost as createHost, createPresenterClient as createClient } from '../../assets/js/presenter/channel.js?v=1.1.83';
import { validAction, validState } from './presenter-core.js?v=1.1.89';

export const createPresenterHost = options => createHost({ ...options, validateState: validState, validateAction: validAction });
export const createPresenterClient = options => createClient({ ...options, validateState: validState, validateAction: validAction });
