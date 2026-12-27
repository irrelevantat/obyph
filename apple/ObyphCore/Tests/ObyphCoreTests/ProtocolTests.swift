import Testing

@testable import ObyphCore

@Suite struct ProtocolTests {
  @Test func sameConstants() {
    let config = vectors.at("config")
    #expect(Config.appId == vectors.at("appId").string)
    #expect(Config.heartbeat == config.at("heartbeat").number)
    #expect(Config.fresh == config.at("fresh").number)
    #expect(Config.alarmPause == config.at("alarmPause").number)
    #expect(Config.rejoin == config.at("rejoin").number)
    #expect(Config.slowConnect == config.at("slowConnect").number)
    let loss = config.at("lossSeconds")
    #expect(Config.lossSeconds.range == loss.at("min").number...loss.at("max").number)
    #expect(Config.lossSeconds.default == loss.at("default").number)
  }

  /// Every message is accepted or dropped as in the web app, and comes out the same.
  @Test func messages() {
    for item in vectors.at("messages").list {
      let input = item.at("input").string
      let message = JSON(parsing: input).flatMap(Message.init(json:))
      #expect(message.map { sorted($0.json).text } == item.at("encoded").orNil.map { sorted(JSON(parsing: $0.string)!).text }, "\(input)")
    }
  }

  @Test func encodingIsStable() {
    let night = Message.setNight(NightSettings())
    #expect(Message(json: night.json) == night)
    let state = Message.state(BabyState())
    #expect(Message(json: state.json) == state)
    #expect(Message.hello(role: .baby, seen: false).json.text
      == #"{"v":1,"type":"hello","role":"baby","seen":false}"#)
  }

  /// The order of keys has no meaning here.
  private func sorted(_ json: JSON) -> JSON {
    switch json {
    case .object(let members):
      .object(members.map { .init($0.key, sorted($0.value)) }.sorted { $0.key < $1.key })
    case .array(let items): .array(items.map(sorted))
    default: json
    }
  }
}

@Suite struct PairingTests {
  @Test func links() {
    for item in vectors.at("links").list {
      let pairing = Pairing(link: item.at("text").string)
      let expected = item.at("pairing").orNil
      #expect(pairing?.roomId == expected?.at("roomId").string, "\(item.at("text").string)")
      #expect(pairing?.key == expected?.at("key").string)
    }
  }

  @Test func newPairings() {
    let (a, b) = (Pairing(), Pairing())
    #expect(a != b)
    #expect(a.roomId.count == 22 && a.key.count == 32)
    #expect(Pairing(link: a.link(base: "https://example.org/obyph/")) == a)
  }

  @Test func sameLinkKeepsThePin() {
    var pinned = Pairing()
    pinned.pin = "user"
    let same = Pairing(roomId: pinned.roomId, key: pinned.key)
    #expect(same.merged(into: pinned) == pinned)
    let next = Pairing()
    #expect(next.merged(into: pinned) == next)
    #expect(next.merged(into: nil) == next)
  }

  @Test func onlyOthersAreForeign() {
    var pairing = Pairing()
    #expect(!pairing.isForeign("x"))
    pairing.pin = "x"
    #expect(!pairing.isForeign("x"))
    #expect(pairing.isForeign("y"))
  }

  @Test func storage() {
    var pairing = Pairing()
    #expect(Pairing(json: pairing.json) == pairing)
    pairing.pin = "user"
    #expect(Pairing(json: pairing.json) == pairing)
    #expect(Pairing(json: ["roomId": "a", "key": "b", "pin": 3]) == nil)
    #expect(Pairing(json: .null) == nil)
  }

  @Test func neverPrintsTheSecret() {
    let pairing = Pairing()
    var dumped = ""
    dump(pairing, to: &dumped)
    for text in ["\(pairing)", String(reflecting: pairing), String(describing: Optional(pairing)), dumped] {
      #expect(!text.contains(pairing.key) && !text.contains(pairing.roomId))
    }
  }
}
