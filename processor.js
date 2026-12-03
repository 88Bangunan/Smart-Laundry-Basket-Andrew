const mqtt = require("mqtt");
const crypto = require("crypto");
const {getEnergyContract} = require("./src/contractClient")

// Same broker and topic as sensor
const BROKER_URL = "mqtt://broker.hivemq.com";
const TOPIC = "smart-basket/smart-laundry-basket/energy/data";

const client = mqtt.connect(BROKER_URL, {
  connectTimeout: 10000,
  reconnectPeriod: 2000,
});

// ---- TX queue to avoid nonce issues ----
let txQueue = Promise.resolve();
function enqueueTx(fn) {
  txQueue = txQueue.then(fn).catch((err) => {
    console.error("❌ storeData tx failed:", err.message || err);
  });
  return txQueue;
}

async function storeOnChain(payload) {
  const { contract } = getEnergyContract();

  console.log("📌 Using contract:", contract.address);
  console.log("🚀 Sending to blockchain:", payload);

  // ✅ storeData(string,string) ONLY (no trailing comma!)
  const tx = await contract.storeData(String(payload.deviceId), String(payload.humidity), String(payload.weight), String(payload.gas), String(payload.dataHash));
  console.log("✅ TX sent:", tx.hash);

  const receipt = await tx.wait(1);
  console.log("⛏️ TX mined block:", receipt.blockNumber, "status:", receipt.status);
}


client.on("connect", () => {
  console.log("✅ Backend connected to MQTT broker:", BROKER_URL);

  client.subscribe(TOPIC, (err) => {
    if (err) {
      console.error("❌ Subscribe error:", err.message);
    } else {
      console.log("👂 Backend listening on topic:", TOPIC);
    }
  });
});

client.on("message", (topic, message) => {
  try {
    const raw = message.toString();
    const data = JSON.parse(raw);

    const dhtSensor = data.find((sensor) => sensor.deviceId === "DHT11");
    const hxSensor = data.find((sensor) => sensor.deviceId === "HX711");
    const mqSensor = data.find((sensor) => sensor.deviceId === "MQ-135");

    console.log("\n📥 Data received:");
    console.log(data);

    if(dhtSensor.humidity > 50 && hxSensor.weight > 4.5 && mqSensor.gas > 2045) {
      const hash = crypto
        .createHash("sha256")
        .update(JSON.stringify(data))
        .digest("hex");
  
      const blockChainReadyPayload = {
        deviceId: "smart-laundry-basket",
        humidity: dhtSensor ? String(dhtSensor.humidity) : "0",
        weight: hxSensor ? String(hxSensor.weight) : "0",
        mqSensor: mqSensor ? String(mqSensor.gas) : "0",
        dataHash: hash,
        receivedAt: new Date().toLocaleTimeString()
      }

      console.log("🔐 SHA256 Hash:");
      console.log(hash);

      console.log("📦 Blockchain-ready payload:");
      console.log(blockChainReadyPayload);
      enqueueTx(() => storeOnChain(blockChainReadyPayload));
    }
    else {
      console.log("Continue Monitoring...");
    }
  } catch (err) {
    console.error("❌ Error processing message:", err.message);
    console.error("Raw message:", message.toString());
  }
});

client.on("reconnect", () => console.log("🔄 Reconnecting to broker..."));
client.on("error", (err) => console.error("❌ MQTT error:", err.message));
client.on("close", () => console.log("🔌 Connection closed"));
