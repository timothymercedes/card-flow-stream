-- Re-enable only the reviewed entry points, after separate approval. Guards never changed.
GRANT EXECUTE ON FUNCTION public.draw_giveaway_winner(uuid) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.request_giveaway_redraw(uuid,text,text) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.decide_giveaway_redraw(uuid,boolean,text) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_giveaway_redraw_approver(uuid,boolean) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.spin_live_wheel(uuid) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.spin_break_wheel(uuid,uuid) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_giveaway_order(uuid) TO authenticated,service_role;
