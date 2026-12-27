#import <CoreAudioTypes/CoreAudioTypes.h>
#import <Foundation/Foundation.h>
#import <WebRTC/WebRTC.h>

NS_ASSUME_NONNULL_BEGIN

/// The audio device that WebRTC sees. It has no hardware behind it.
///
/// The module that WebRTC brings along opens a microphone even if it only has to play, and it stops
/// all output as soon as a connection ends. Here WebRTC only gets and delivers samples. The app owns
/// the real audio engine and keeps it running.
///
/// All samples are 16 bit, one channel, 48 kHz.
NS_SWIFT_SENDABLE
@interface OBYAudioDevice : NSObject

/// Samples per second in both directions.
@property(class, readonly) double sampleRate;

/// Creates the factory that uses this device. Call this once.
- (RTC_OBJC_TYPE(RTCPeerConnectionFactory) *)makeFactory;

/// Fills the buffer with sound of the partner, or with silence. For the output thread.
/// Returns NO for silence without a connection.
- (BOOL)pullPlayout:(int16_t *)samples
             frames:(uint32_t)frames
          timestamp:(const AudioTimeStamp *)timestamp;

/// Hands over sound of the microphone. Dropped if no connection wants it.
- (void)pushRecording:(const int16_t *)samples
               frames:(uint32_t)frames
            timestamp:(const AudioTimeStamp *)timestamp;

/// Call these before another thread takes over, for example after a new start of the engine.
- (void)outputThreadWillChange;
- (void)inputThreadWillChange;

@end

NS_ASSUME_NONNULL_END
