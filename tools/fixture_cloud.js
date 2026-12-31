// Standalone single-user fixture for deterministic render tests.
// The separate lease tests exercise competing clients and PostgreSQL.
module.exports = function fixtureCloud() {
  const local = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    if (new URL(url,location.href).origin === location.origin) return local(url,opts);
    if (url.includes('/auth/')) return Response.json({
      access_token:'mock',refresh_token:'mock',user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}
    });
    if (url.endsWith('/te_claim')) return Response.json({
      ok:true,epoch:1,token:'fixture',admin:false,save_data:null,username:'Fixture'
    });
    if (url.endsWith('/te_session')) return Response.json({ok:true});
    return Response.json([]);
  };
};
