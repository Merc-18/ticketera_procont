import { supabase } from './supabase'
import { createCardOperations } from './card-operations-client'
export * from './card-operations-client'
export const cardOperations = createCardOperations(supabase, sessionStorage)
