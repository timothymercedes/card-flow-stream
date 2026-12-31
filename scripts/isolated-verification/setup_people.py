import sys; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
B = {"full_name": "Iso Buyer", "address_line1": "1 Centre St", "address_city": "New York", "address_state": "NY", "address_zip": "10007", "address_country": "US", "phone": "2125550100"}
S = {"full_name": "Iso Seller", "is_seller": True, "seller_status": "approved", "address_line1": "215 Clayton St", "address_city": "San Francisco", "address_state": "CA", "address_zip": "94117", "address_country": "US", "phone": "4155550100"}
member("owner", {"full_name": "Iso Owner"}, roles=("owner", "admin")); member("admin", {"full_name": "Iso Admin"}, roles=("admin",)); member("staff", {"full_name": "Iso Staff"}, roles=("support",))
member("seller", S); member("buyer", B); member("buyer2", {**B, "full_name": "Iso Buyer Two"})
for k in ("owner", "admin", "staff", "seller", "buyer", "buyer2"):
    a = Api(k); r = [a.rpc("accept_required_legal_documents", {"_version": "1.2", "_user_agent": "isolated-verification"})]
    if k == "seller": r.append(a.rpc("accept_seller_agreement", {"_version": "1.0", "_user_agent": "isolated-verification"}))
    print(k, state()["people"][k]["id"], [x[0] for x in r], [str(x[1])[:120] for x in r if x[0] >= 300])
print(sql("select p.username, p.seller_status, p.tos_accepted, p.agreements_version, (select string_agg(role::text, ',') from public.user_roles r where r.user_id = p.id) from public.profiles p order by 1"))
