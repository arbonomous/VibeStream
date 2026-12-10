// Bundled offline OCR backend. Its TSV stdout is consumed only by the app.
import Foundation
import ImageIO
import Vision

func recognize() throws {
    let png = FileHandle.standardInput.readDataToEndOfFile()
    guard let source = CGImageSourceCreateWithData(png as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw NSError(domain: "VibeStreamOCR", code: 1)
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    let width = CGFloat(image.width)
    let height = CGFloat(image.height)
    print("level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext")
    for (line, observation) in (request.results ?? []).enumerated() {
        guard let candidate = observation.topCandidates(1).first else { continue }
        // A whitespace delimiter keeps credential punctuation in the same box.
        let string = candidate.string
        var from = string.startIndex
        var index = 0
        while from < string.endIndex {
            if string[from].isWhitespace { from = string.index(after: from); continue }
            let to = string[from...].firstIndex(where: { $0.isWhitespace }) ?? string.endIndex
            let range = from..<to
            let box = (try candidate.boundingBox(for: range))?.boundingBox ?? observation.boundingBox
            let left = max(0, Int(floor(box.minX * width)))
            let top = max(0, Int(floor((1 - box.maxY) * height)))
            let right = min(image.width, Int(ceil(box.maxX * width)))
            let bottom = min(image.height, Int(ceil((1 - box.minY) * height)))
            index += 1
            if right > left && bottom > top {
                print("5\t1\t1\t1\t\(line + 1)\t\(index)\t\(left)\t\(top)\t\(right - left)\t\(bottom - top)\t\(Int(candidate.confidence * 100))\t\(string[range])")
            }
            from = to
        }
    }
}

do {
    try recognize()
} catch {
    FileHandle.standardError.write(Data("Vision OCR failed\n".utf8))
    exit(1)
}
