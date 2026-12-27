#import "OBYAudioDevice.h"

#import <TargetConditionals.h>
#import <os/lock.h>

#if TARGET_OS_OSX
#import "RTCAudioDevice+Mac.h"
#else
#import <WebRTC/RTCAudioDevice.h>
#endif

static const double kSampleRate = 48000;
static const NSTimeInterval kBufferDuration = 0.01;

@interface OBYAudioDevice () <RTC_OBJC_TYPE (RTCAudioDevice)>
@end

@implementation OBYAudioDevice {
  id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)> _delegate;
  RTC_OBJC_TYPE(RTCAudioDeviceGetPlayoutDataBlock) _getPlayoutData;
  RTC_OBJC_TYPE(RTCAudioDeviceDeliverRecordedDataBlock) _deliverRecordedData;
  // The audio threads only ever try to get these locks, so they never wait.
  os_unfair_lock _outputLock;
  os_unfair_lock _inputLock;
  BOOL _isPlayoutInitialized;
  BOOL _isPlaying;
  BOOL _isRecordingInitialized;
  BOOL _isRecording;
}

+ (double)sampleRate {
  return kSampleRate;
}

- (instancetype)init {
  if ((self = [super init])) {
    _outputLock = OS_UNFAIR_LOCK_INIT;
    _inputLock = OS_UNFAIR_LOCK_INIT;
  }
  return self;
}

- (RTC_OBJC_TYPE(RTCPeerConnectionFactory) *)makeFactory {
  return [[RTC_OBJC_TYPE(RTCPeerConnectionFactory) alloc]
      initWithEncoderFactory:[[RTC_OBJC_TYPE(RTCDefaultVideoEncoderFactory) alloc] init]
              decoderFactory:[[RTC_OBJC_TYPE(RTCDefaultVideoDecoderFactory) alloc] init]
                 audioDevice:self];
}

- (id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)>)currentDelegate {
  os_unfair_lock_lock(&_outputLock);
  id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)> delegate = _delegate;
  os_unfair_lock_unlock(&_outputLock);
  return delegate;
}

#pragma mark Audio threads

- (BOOL)pullPlayout:(int16_t *)samples
             frames:(uint32_t)frames
          timestamp:(const AudioTimeStamp *)timestamp {
  const uint32_t size = frames * sizeof(int16_t);
  OSStatus status = kAudioUnitErr_Uninitialized;
  if (os_unfair_lock_trylock(&_outputLock)) {
    if (_isPlaying) {
      AudioUnitRenderActionFlags flags = 0;
      AudioBufferList buffers = {.mNumberBuffers = 1, .mBuffers = {{1, size, samples}}};
      status = _getPlayoutData(&flags, timestamp, 0, frames, &buffers);
    }
    os_unfair_lock_unlock(&_outputLock);
  }
  if (status != noErr) memset(samples, 0, size);
  return status == noErr;
}

- (void)pushRecording:(const int16_t *)samples
               frames:(uint32_t)frames
            timestamp:(const AudioTimeStamp *)timestamp {
  if (!os_unfair_lock_trylock(&_inputLock)) return;
  if (_isRecording) {
    AudioUnitRenderActionFlags flags = 0;
    const AudioBufferList buffers = {
        .mNumberBuffers = 1,
        .mBuffers = {{1, frames * (uint32_t)sizeof(int16_t), (void *)samples}}};
    _deliverRecordedData(&flags, timestamp, 1, frames, &buffers, NULL, nil);
  }
  os_unfair_lock_unlock(&_inputLock);
}

- (void)outputThreadWillChange {
  id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)> delegate = [self currentDelegate];
  [delegate dispatchAsync:^{
    [delegate notifyAudioOutputInterrupted];
  }];
}

- (void)inputThreadWillChange {
  id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)> delegate = [self currentDelegate];
  [delegate dispatchAsync:^{
    [delegate notifyAudioInputInterrupted];
  }];
}

#pragma mark RTCAudioDevice

- (double)deviceInputSampleRate {
  return kSampleRate;
}
- (double)deviceOutputSampleRate {
  return kSampleRate;
}
- (NSTimeInterval)inputIOBufferDuration {
  return kBufferDuration;
}
- (NSTimeInterval)outputIOBufferDuration {
  return kBufferDuration;
}
- (NSInteger)inputNumberOfChannels {
  return 1;
}
- (NSInteger)outputNumberOfChannels {
  return 1;
}
- (NSTimeInterval)inputLatency {
  return 0;
}
- (NSTimeInterval)outputLatency {
  return 0;
}

- (BOOL)isInitialized {
  return _delegate != nil;
}

- (BOOL)initializeWithDelegate:(id<RTC_OBJC_TYPE(RTCAudioDeviceDelegate)>)delegate {
  os_unfair_lock_lock(&_outputLock);
  _delegate = delegate;
  os_unfair_lock_unlock(&_outputLock);
  _getPlayoutData = delegate.getPlayoutData;
  _deliverRecordedData = delegate.deliverRecordedData;
  return YES;
}

- (BOOL)terminateDevice {
  [self stopPlayout];
  [self stopRecording];
  os_unfair_lock_lock(&_outputLock);
  _delegate = nil;
  os_unfair_lock_unlock(&_outputLock);
  _getPlayoutData = nil;
  _deliverRecordedData = nil;
  return YES;
}

- (BOOL)isPlayoutInitialized {
  return _isPlayoutInitialized;
}
- (BOOL)initializePlayout {
  _isPlayoutInitialized = YES;
  return YES;
}
- (BOOL)isPlaying {
  return _isPlaying;
}
- (BOOL)startPlayout {
  os_unfair_lock_lock(&_outputLock);
  _isPlaying = _getPlayoutData != nil;
  os_unfair_lock_unlock(&_outputLock);
  return YES;
}
- (BOOL)stopPlayout {
  os_unfair_lock_lock(&_outputLock);
  _isPlaying = NO;
  os_unfair_lock_unlock(&_outputLock);
  _isPlayoutInitialized = NO;
  return YES;
}

- (BOOL)isRecordingInitialized {
  return _isRecordingInitialized;
}
- (BOOL)initializeRecording {
  _isRecordingInitialized = YES;
  return YES;
}
- (BOOL)isRecording {
  return _isRecording;
}
- (BOOL)startRecording {
  os_unfair_lock_lock(&_inputLock);
  _isRecording = _deliverRecordedData != nil;
  os_unfair_lock_unlock(&_inputLock);
  return YES;
}
- (BOOL)stopRecording {
  os_unfair_lock_lock(&_inputLock);
  _isRecording = NO;
  os_unfair_lock_unlock(&_inputLock);
  _isRecordingInitialized = NO;
  return YES;
}

@end
