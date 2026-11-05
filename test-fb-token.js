import axios from "axios";
import dotenv from "dotenv";
dotenv.config();

async function testFacebookToken() {
  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN;
  if (!fbToken) {
    console.log("❌ No FACEBOOK_ACCESS_TOKEN in env");
    return;
  }
  
  try {
    const res = await axios.get("https://graph.facebook.com/v21.0/me/accounts", {
      params: {
        fields: "id,name,access_token,instagram_business_account",
        access_token: fbToken,
      },
    });

    const pages = res.data?.data || [];
    console.log("✅ Facebook Token is VALID!");
    console.log(`Found ${pages.length} Facebook Page(s):`);

    let connectedCount = 0;
    pages.forEach((page, index) => {
      const ig = page.instagram_business_account;
      if (ig?.id) {
        connectedCount++;
        console.log(`  [${index + 1}] "${page.name}" (ID: ${page.id}) -> IG Business Account ID: ${ig.id} ✅ READY`);
      } else {
        console.log(`  [${index + 1}] "${page.name}" (ID: ${page.id}) -> No Instagram Business Account connected ❌`);
      }
    });

    if (connectedCount === 0) {
      console.log("\n⚠️ ACTION REQUIRED:");
      console.log("None of your Facebook Pages are connected to an Instagram Professional/Business account.");
      console.log("To fix:");
      console.log("1. Open Facebook or Meta Business Suite.");
      console.log("2. Open your Page -> Settings -> Linked Accounts -> Instagram.");
      console.log("3. Connect an Instagram Professional (Business or Creator) account.");
    } else {
      console.log(`\n🎉 ${connectedCount} page(s) ready for Instagram Business Discovery!`);
    }
  } catch (error) {
    console.log("❌ Facebook Token is INVALID or EXPIRED!");
    console.log(error.response?.data?.error || error.message);
  }
}

testFacebookToken();
