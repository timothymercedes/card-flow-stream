// The one way pages call a backend function when they hand the call to a helper. Passing
// `supabase.functions.invoke` itself detaches it from its client, and the call then fails in the
// browser before any request is sent ("undefined is not an object (evaluating 'this.region')"),
// which members saw as "Could not set up the broadcast input."
import { supabase } from '@/integrations/supabase/client';

export const backendInvoke: typeof supabase.functions.invoke = (name, options) => supabase.functions.invoke(name, options);
